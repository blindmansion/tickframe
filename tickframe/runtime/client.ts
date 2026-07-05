import { InputBuffer, StateBuffer } from "../buffers";
import type { Clock } from "../clock";
import { DEFAULT_CLOCK } from "../clock";
import { interpolate, interpolateForRender } from "../simulation/interpolation";
import { reconcile, restoreNonOwned } from "../simulation/reconciliation";
import { resimulate } from "../simulation/resimulation";
import {
  copyRenderOnlyFields,
  ensureRenderOnlyInitialized,
} from "../simulation/renderOnly";
import { SnapshotBuffer } from "../simulation/snapshot";
import {
  MessageType,
  MESSAGE_TYPE_SIZE,
  GAME_MESSAGE_HEADER_SIZE,
  PING_PONG_SIZE,
  SendBuffer,
  writeGameHeader,
  writePingPong,
  readGameHeader,
  readPingPongTimestamp,
} from "../network/messages";
import type { FieldType, Infer, Schema } from "../schema";
import type { ClientTransport } from "../network/transport";
import type {
  ApplyInputFn,
  PlayerInput,
  RenderFn,
  RuntimeOptions,
  TickFn,
  TransformInputFn,
} from "./types";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Client Runtime
// =============================================================================

/**
 * ClientRuntime configuration options.
 *
 * Note: The client does not receive `initialState` — it waits for the first
 * STATE message from the server to initialize. This enables mid-game joining.
 */
export interface ClientRuntimeOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The schema defining the game state structure.
   */
  schema: S;

  /**
   * The schema defining player input structure.
   */
  inputSchema: I;

  /**
   * The game configuration (received via HTTP before connecting).
   */
  config: C;

  /**
   * Apply a player's input to the game state.
   * Called for each player input before the tick function.
   */
  applyInput: ApplyInputFn<S, Infer<I>, C>;

  /**
   * The tick function called each simulation step.
   * Called after all inputs have been applied.
   */
  tick: TickFn<S, C>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<S, RenderContext, C>;

  /**
   * Optional function to transform raw browser input into game input.
   */
  transformInput?: TransformInputFn<S, Infer<I>, RenderContext, C>;

  /**
   * The player ID for this client.
   */
  playerId: string;

  /**
   * The rendering context passed to the render function.
   */
  renderContext: RenderContext;

  /**
   * The transport for network communication.
   */
  transport: ClientTransport;

  /**
   * Framework-defined runtime options.
   */
  options: RuntimeOptions;

  /**
   * The clock for timing.
   * @default DEFAULT_CLOCK
   */
  clock?: Clock;

  /**
   * Interpolation delay for non-owned entities, in milliseconds.
   * Non-owned entities are rendered this far behind the latest server state
   * to ensure smooth interpolation between known positions.
   * @default 100
   */
  interpolationDelay?: number;
}

/**
 * The ClientRuntime orchestrates the game loop, interpolation, and rendering.
 *
 * The client starts in an uninitialized state and waits for the first STATE
 * message from the server before it can run ticks or render. This enables
 * mid-game joining — the server sends the current state, and the client
 * initializes from that rather than from a config-based initial state.
 *
 * Check `isReady` before calling `doTick()` or `doRender()`.
 */
export class ClientRuntime<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  private readonly config: C;
  private readonly options: RuntimeOptions;
  private readonly clock: Clock;
  readonly playerId: string;
  private readonly applyInputFn: ApplyInputFn<S, Infer<I>, C>;
  private readonly tickFn: TickFn<S, C>;
  private readonly renderFn: RenderFn<S, RenderContext, C>;
  private readonly transformInputFn?: TransformInputFn<
    S,
    Infer<I>,
    RenderContext,
    C
  >;
  private readonly _renderContext: RenderContext;
  private readonly transport: ClientTransport;

  // Pre-allocated buffer for encoding outgoing messages
  private readonly sendBuffer: SendBuffer;

  // Initialization state — undefined until first STATE received
  private currentTick: number | undefined;
  private prevState: Infer<S> | undefined;
  private currState: Infer<S> | undefined;

  // Last received server state - used as reference for non-owned objects
  // After running tick(), non-owned objects are restored to these values
  private lastServerState: Infer<S> | undefined;

  // State history for rollback/reconciliation
  private readonly stateBuffer: StateBuffer<Infer<S>>;

  // Snapshot buffer for non-owned entity interpolation
  private readonly snapshotBuffer: SnapshotBuffer<Infer<S>>;

  // Interpolation delay for non-owned entities (milliseconds)
  private readonly interpolationDelay: number;

  // Per-player input buffers (indexed by tick)
  private readonly inputBuffers = new Map<string, InputBuffer<Infer<I>>>();

  constructor(opts: ClientRuntimeOptions<S, I, C, RenderContext>) {
    this.schema = opts.schema;
    this.inputSchema = opts.inputSchema;
    this.config = opts.config;
    this.options = opts.options;
    this.clock = opts.clock ?? DEFAULT_CLOCK;
    this.playerId = opts.playerId;
    this.applyInputFn = opts.applyInput;
    this.tickFn = opts.tick;
    this.renderFn = opts.render;
    this.transformInputFn = opts.transformInput;
    this._renderContext = opts.renderContext;
    this.transport = opts.transport;

    // Pre-allocate send buffer
    this.sendBuffer = new SendBuffer(2048);

    // Initialize state buffer
    this.stateBuffer = new StateBuffer(this.schema);

    // Initialize snapshot buffer for non-owned entity interpolation
    this.snapshotBuffer = new SnapshotBuffer();
    this.interpolationDelay = opts.interpolationDelay ?? 100;

    // Create input buffer for local player
    this.inputBuffers.set(this.playerId, new InputBuffer());

    // Listen for incoming state messages
    this.transport.on("message", this.handleMessage.bind(this));
  }

  /**
   * Whether the client has received initial state from the server.
   * Returns false until the first STATE message is received.
   * Check this before calling doTick() or doRender().
   */
  get isReady(): boolean {
    return this.currState !== undefined;
  }

  /**
   * Handle incoming message from server.
   * Message format: [type: uint8][...payload]
   */
  private handleMessage(data: Uint8Array): void {
    if (data.length < MESSAGE_TYPE_SIZE) {
      return; // Invalid message
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const messageType = view.getUint8(0);

    switch (messageType) {
      case MessageType.STATE:
        this.handleStateMessage(view, data);
        break;
      case MessageType.PONG:
        this.handlePongMessage(view);
        break;
      // Ignore unknown message types
    }
  }

  /**
   * Handle incoming state message.
   * Format: [type: uint8][tick: uint32][timestamp: float64][state: encoded]
   *
   * On the first STATE message, the client initializes its state and tick.
   * Subsequent STATE messages trigger reconciliation and resimulation.
   */
  private handleStateMessage(view: DataView, data: Uint8Array): void {
    const { tick: serverTick, timestamp: serverTimestamp } =
      readGameHeader(view);

    // Decode state starting after full header
    const { value: serverState } = this.schema.decode(
      view,
      data,
      GAME_MESSAGE_HEADER_SIZE
    );

    // Validate the state
    this.schema.assertValid(serverState);

    // Track the last received server tick and timestamp
    this._lastServerTick = serverTick;
    this._lastServerTimestamp = serverTimestamp;

    // Store server state for non-owned object reference
    this.lastServerState = structuredClone(serverState);

    // Add to snapshot buffer for non-owned entity interpolation
    this.snapshotBuffer.add(
      serverState,
      serverTick,
      serverTimestamp,
      this.clock.now()
    );

    // First STATE message: initialize the client
    if (!this.isReady) {
      this.currentTick = serverTick;
      this.currState = structuredClone(serverState);
      this.prevState = structuredClone(serverState);
      this.stateBuffer.clear();
      this.stateBuffer.save(serverTick, serverState);
      return;
    }

    // Store the authoritative state
    this.stateBuffer.save(serverTick, serverState);

    // If server tick is in the past relative to our current tick, reconcile
    if (this.currentTick !== undefined && serverTick < this.currentTick) {
      this.reconcileAndResimulate(serverTick, serverState);
    }
  }

  /**
   * Reconcile server state with local state and resimulate to current tick.
   *
   * This is called when we receive server state for a past tick:
   * 1. Reconcile: Use server state as base for resimulation
   * 2. Resimulate: Re-apply local inputs from serverTick to currentTick,
   *    restoring non-owned objects before each tick to prevent drift
   * 3. Update: Set the result as our current state
   */
  private reconcileAndResimulate(
    serverTick: number,
    serverState: Infer<S>
  ): void {
    if (this.currentTick === undefined || this.currState === undefined) {
      return;
    }

    const oldClientState = this.currState;

    // Step 1: Reconcile - use server state as base for resimulation
    const { state: reconciledState } = reconcile({
      schema: this.schema,
      serverState,
      context: { playerId: this.playerId },
    });

    // Step 2: Resimulate from server tick + 1 to current tick
    // The server state already has inputs for serverTick applied, so we
    // start from the next tick to avoid double-applying inputs.
    // We restore non-owned objects before each tick to keep them at their
    // server-authoritative positions during collision/interactions.
    if (serverTick + 1 < this.currentTick) {
      resimulate({
        applyInputFn: this.applyInputFn,
        tickFn: this.tickFn,
        schema: this.schema,
        inputBuffers: this.inputBuffers,
        config: this.config,
        state: reconciledState,
        fromTick: serverTick + 1,
        toTick: this.currentTick,
        beforeTick: (_tick, state) => {
          // Restore non-owned objects to server state before each tick.
          // This keeps remote players at their authoritative positions during
          // collision resolution, preventing drift and misprediction.
          restoreNonOwned({
            schema: this.schema,
            target: state,
            source: serverState,
            playerId: this.playerId,
          });
        },
        onTick: (tick, state) => {
          // Update state buffer with resimulated states
          this.stateBuffer.save(tick, state);
        },
      });
    }

    // Preserve client-local renderOnly state across reconciliation/resimulation.
    // (renderOnly is frame-driven and should not be taken from server state.)
    copyRenderOnlyFields(this.schema, reconciledState, oldClientState);
    ensureRenderOnlyInitialized(this.schema, reconciledState);

    // Step 3: Update current state
    this.currState = reconciledState;
  }

  /**
   * Handle incoming pong message.
   * Format: [type: uint8][timestamp: float64]
   */
  private handlePongMessage(view: DataView): void {
    this._lastPongTimestamp = readPingPongTimestamp(view);
  }

  private _lastServerTick: number | undefined;
  private _lastServerTimestamp: number | undefined;
  private _lastPongTimestamp: number | undefined;

  /**
   * The current tick number.
   * Returns undefined if the client hasn't received initial state yet.
   */
  get tick(): number | undefined {
    return this.currentTick;
  }

  /**
   * Get the current state (post-tick).
   * Returns undefined if the client hasn't received initial state yet.
   */
  getState(): Infer<S> | undefined {
    return this.currState;
  }

  /**
   * Get the previous state (pre-tick).
   * Returns undefined if the client hasn't received initial state yet.
   */
  getPrevState(): Infer<S> | undefined {
    return this.prevState;
  }

  /**
   * Get the game configuration.
   */
  getConfig(): C {
    return this.config;
  }

  /**
   * Get the runtime options.
   */
  getOptions(): RuntimeOptions {
    return this.options;
  }

  /**
   * Get the rendering context.
   */
  getRenderContext(): RenderContext {
    return this._renderContext;
  }

  /**
   * Whether this game has a transformInput function defined.
   */
  get hasTransformInput(): boolean {
    return this.transformInputFn !== undefined;
  }

  /**
   * Transform raw browser input into game input.
   * If no transformInput function is defined, returns the raw input cast to the input type.
   *
   * @param raw - The raw input from the browser.
   * @returns The transformed input matching the game's input schema.
   * @throws {Error} If called before isReady is true (state needed for transform).
   */
  transformInput(raw: unknown): Infer<I> {
    if (!this.transformInputFn) {
      // No transform function - assume raw is already the correct type
      return raw as Infer<I>;
    }

    if (this.currState === undefined) {
      throw new Error(
        "ClientRuntime.transformInput() called before receiving initial state. Check isReady first."
      );
    }

    // Call the transform function with render view of state
    return this.transformInputFn(
      raw,
      this.currState as Parameters<
        TransformInputFn<S, Infer<I>, RenderContext, C>
      >[1],
      this.playerId,
      this._renderContext,
      this.config
    );
  }

  /**
   * Get the last tick number received from the server.
   * Returns undefined if no state has been received yet.
   */
  get lastServerTick(): number | undefined {
    return this._lastServerTick;
  }

  /**
   * Get the server timestamp from the last state message received.
   * This is the server's clock time when the state was broadcast.
   * Returns undefined if no state has been received yet.
   */
  get lastServerTimestamp(): number | undefined {
    return this._lastServerTimestamp;
  }

  /**
   * Get the timestamp from the last pong message received.
   * This is the same timestamp that was sent in the ping.
   * Returns undefined if no pong has been received yet.
   */
  get lastPongTimestamp(): number | undefined {
    return this._lastPongTimestamp;
  }

  /**
   * Advance the simulation by one tick.
   * Restores non-owned state first, then applies inputs and runs the tick function.
   *
   * For owned objects: predicted based on local inputs.
   * For non-owned objects: kept at last known server state during the tick, so collision
   * and other interactions use their authoritative positions.
   *
   * @throws {Error} If called before isReady is true.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    if (
      this.currentTick === undefined ||
      this.currState === undefined ||
      this.prevState === undefined ||
      this.lastServerState === undefined
    ) {
      throw new Error(
        "ClientRuntime.doTick() called before receiving initial state. Check isReady first."
      );
    }

    // Save current state as previous before advancing
    this.prevState = structuredClone(this.currState);

    // Restore non-owned objects to server state BEFORE running tick.
    // This ensures that collision and other interactions use the authoritative positions
    // of remote players, not drifted/predicted positions.
    restoreNonOwned({
      schema: this.schema,
      target: this.currState,
      source: this.lastServerState,
      playerId: this.playerId,
    });

    // Gather inputs for this tick (client only has local player's input)
    const inputs: PlayerInput<Infer<I>>[] = [];
    const localInput = this.inputBuffers
      .get(this.playerId)
      ?.get(this.currentTick);
    if (localInput !== undefined) {
      inputs.push({ playerId: this.playerId, input: localInput });
    }

    // Apply each input (clientAuth state mutations)
    // Cast to ApplyInputView - at runtime the underlying state is the same object
    for (const { playerId, input } of inputs) {
      this.applyInputFn(
        playerId,
        input,
        this.currState as Parameters<ApplyInputFn<S, Infer<I>, C>>[2],
        this.config
      );
    }

    // Run the tick function (server-authoritative state mutations)
    // Cast to TickView - at runtime the underlying state is the same object
    this.tickFn(
      this.currentTick,
      this.currState as Parameters<TickFn<S, C>>[1],
      this.config
    );
    this.schema.assertValid(this.currState);

    // Save state to buffer for rollback/reconciliation
    this.stateBuffer.save(this.currentTick, this.currState);

    this.currentTick++;
  }

  /**
   * Render the current frame with interpolation.
   *
   * Owned objects (local player) interpolate between prevState and currState
   * using the client tick alpha for smooth prediction.
   *
   * Non-owned objects (remote players) interpolate between server snapshots
   * using a delayed render time, providing smooth motion for remote entities.
   *
   * @param alpha - Interpolation factor between previous and current state (0-1).
   *                0 = render prevState, 1 = render currState.
   * @throws {Error} If called before isReady is true.
   */
  doRender(alpha: number): void {
    if (this.currState === undefined || this.prevState === undefined) {
      throw new Error(
        "ClientRuntime.doRender() called before receiving initial state. Check isReady first."
      );
    }

    // Ensure render-only fields have stable initial values before interpolation/rendering.
    ensureRenderOnlyInitialized(this.schema, this.currState);

    // Calculate render time for non-owned entities (slightly in the past)
    const renderTime = this.clock.now() - this.interpolationDelay;
    const bracket = this.snapshotBuffer.getBracket(renderTime);

    let renderState: Infer<S>;

    if (bracket) {
      // Use ownership-aware interpolation
      renderState = interpolateForRender(this.schema, {
        playerId: this.playerId,
        prevState: this.prevState,
        currState: this.currState,
        clientAlpha: alpha,
        prevServerState: bracket.from.state,
        currServerState: bracket.to.state,
        serverAlpha: bracket.alpha,
      });
    } else {
      // No snapshot bracket available - fall back to client-only interpolation
      renderState = interpolate(
        this.schema,
        this.prevState,
        this.currState,
        alpha
      );
    }

    // Cast to RenderView - at runtime the underlying state is the same object
    this.renderFn(
      this.playerId,
      renderState as Parameters<RenderFn<S, RenderContext, C>>[1],
      this._renderContext,
      this.config
    );

    // Persist any renderOnly mutations back into canonical state so they
    // proceed continuously frame-to-frame.
    copyRenderOnlyFields(this.schema, this.currState, renderState);
  }

  /**
   * Validate and send player input to the server.
   * Also stores the input in the local player's buffer for rollback.
   * Message format: [type: uint8][tick: uint32][timestamp: float64][input: encoded]
   *
   * @param input - The input to send (must match inputSchema).
   * @throws {Error} If called before isReady is true.
   * @throws {ValidationError} If the input is invalid according to the schema.
   */
  sendInput(input: Infer<I>): void {
    if (this.currentTick === undefined) {
      throw new Error(
        "ClientRuntime.sendInput() called before receiving initial state. Check isReady first."
      );
    }

    this.inputSchema.assertValid(input);

    const timestamp = this.clock.now();

    // Store in local player's input buffer
    const localBuffer = this.inputBuffers.get(this.playerId);
    if (localBuffer) {
      localBuffer.set(this.currentTick, input, timestamp);
    }

    const inputSize = this.inputSchema.calcSize(input);
    const totalSize = GAME_MESSAGE_HEADER_SIZE + inputSize;
    this.sendBuffer.ensureCapacity(totalSize);

    writeGameHeader(
      this.sendBuffer.dataView,
      MessageType.INPUT,
      this.currentTick,
      timestamp
    );

    const bytesWritten = this.inputSchema.encode(
      input,
      this.sendBuffer.dataView,
      this.sendBuffer.bytes,
      GAME_MESSAGE_HEADER_SIZE
    );

    this.transport.send(
      this.sendBuffer.slice(0, GAME_MESSAGE_HEADER_SIZE + bytesWritten)
    );
  }

  /**
   * Send a ping message to the server.
   * The server will respond with a pong containing the same timestamp.
   * Message format: [type: uint8][timestamp: float64]
   * @param timestamp - The timestamp to include in the ping (e.g., performance.now())
   */
  sendPing(timestamp: number): void {
    this.sendBuffer.ensureCapacity(PING_PONG_SIZE);
    writePingPong(this.sendBuffer.dataView, MessageType.PING, timestamp);
    this.transport.send(this.sendBuffer.slice(0, PING_PONG_SIZE));
  }

  /**
   * Get the state buffer (for rollback/reconciliation).
   */
  getStateBuffer(): StateBuffer<Infer<S>> {
    return this.stateBuffer;
  }

  /**
   * Get the input buffer for a specific player.
   * Returns undefined if no buffer exists for that player.
   */
  getInputBuffer(playerId: string): InputBuffer<Infer<I>> | undefined {
    return this.inputBuffers.get(playerId);
  }

  /**
   * Get or create an input buffer for a player.
   * Useful when receiving inputs from other players.
   */
  getOrCreateInputBuffer(playerId: string): InputBuffer<Infer<I>> {
    let buffer = this.inputBuffers.get(playerId);
    if (!buffer) {
      buffer = new InputBuffer();
      this.inputBuffers.set(playerId, buffer);
    }
    return buffer;
  }

  /**
   * Get the snapshot buffer (for non-owned entity interpolation).
   */
  getSnapshotBuffer(): SnapshotBuffer<Infer<S>> {
    return this.snapshotBuffer;
  }
}
