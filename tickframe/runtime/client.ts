import { InputBuffer, StateBuffer } from "../buffers";
import { interpolate } from "../simulation/interpolation";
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
  readonly playerId: string;
  private readonly applyInputFn: ApplyInputFn<S, Infer<I>, C>;
  private readonly tickFn: TickFn<S, C>;
  private readonly renderFn: RenderFn<S, RenderContext, C>;
  private readonly renderContext: RenderContext;
  private readonly transport: ClientTransport;

  // Pre-allocated buffer for encoding outgoing messages
  private readonly sendBuffer: SendBuffer;

  // Initialization state — undefined until first STATE received
  private currentTick: number | undefined;
  private prevState: Infer<S> | undefined;
  private currState: Infer<S> | undefined;

  // State history for rollback/reconciliation
  private readonly stateBuffer: StateBuffer<Infer<S>>;

  // Per-player input buffers (indexed by tick)
  private readonly inputBuffers = new Map<string, InputBuffer<Infer<I>>>();

  constructor(opts: ClientRuntimeOptions<S, I, C, RenderContext>) {
    this.schema = opts.schema;
    this.inputSchema = opts.inputSchema;
    this.config = opts.config;
    this.options = opts.options;
    this.playerId = opts.playerId;
    this.applyInputFn = opts.applyInput;
    this.tickFn = opts.tick;
    this.renderFn = opts.render;
    this.renderContext = opts.renderContext;
    this.transport = opts.transport;

    // Pre-allocate send buffer
    this.sendBuffer = new SendBuffer(2048);

    // Initialize state buffer
    this.stateBuffer = new StateBuffer(this.schema);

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
   * Format: [type: uint8][tick: uint32][state: encoded]
   *
   * On the first STATE message, the client initializes its state and tick.
   * Subsequent STATE messages are stored in the buffer for reconciliation.
   */
  private handleStateMessage(view: DataView, data: Uint8Array): void {
    const { tick: serverTick } = readGameHeader(view);

    // Decode state starting after full header
    const { value: state } = this.schema.decode(
      view,
      data,
      GAME_MESSAGE_HEADER_SIZE
    );

    // Validate the state
    this.schema.assertValid(state);

    // First STATE message: initialize the client
    if (!this.isReady) {
      this.currentTick = serverTick;
      this.currState = structuredClone(state);
      this.prevState = structuredClone(state);
      this.stateBuffer.clear();
    }

    // Store the authoritative state for reconciliation
    this.stateBuffer.save(serverTick, state);

    // Track the last received server tick
    this._lastServerTick = serverTick;
  }

  /**
   * Handle incoming pong message.
   * Format: [type: uint8][timestamp: float64]
   */
  private handlePongMessage(view: DataView): void {
    this._lastPongTimestamp = readPingPongTimestamp(view);
  }

  private _lastServerTick: number | undefined;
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
   * Get the last tick number received from the server.
   * Returns undefined if no state has been received yet.
   */
  get lastServerTick(): number | undefined {
    return this._lastServerTick;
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
   * Applies inputs, runs the tick function, saves state to buffer for potential rollback.
   *
   * @throws {Error} If called before isReady is true.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    if (
      this.currentTick === undefined ||
      this.currState === undefined ||
      this.prevState === undefined
    ) {
      throw new Error(
        "ClientRuntime.doTick() called before receiving initial state. Check isReady first."
      );
    }

    // Save current state as previous before advancing
    this.prevState = structuredClone(this.currState);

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
      this.applyInputFn(playerId, input, this.currState as Parameters<ApplyInputFn<S, Infer<I>, C>>[2], this.config);
    }

    // Run the tick function (server-authoritative state mutations)
    // Cast to TickView - at runtime the underlying state is the same object
    this.tickFn(this.currentTick, this.currState as Parameters<TickFn<S, C>>[1], this.config);
    this.schema.assertValid(this.currState);

    // Save state to buffer for rollback/reconciliation
    this.stateBuffer.save(this.currentTick, this.currState);

    this.currentTick++;
  }

  /**
   * Render the current frame with interpolation.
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

    const renderState = interpolate(
      this.schema,
      this.prevState,
      this.currState,
      alpha
    );
    // Cast to RenderView - at runtime the underlying state is the same object
    this.renderFn(this.playerId, renderState as Parameters<RenderFn<S, RenderContext, C>>[1], this.renderContext, this.config);
  }

  /**
   * Validate and send player input to the server.
   * Also stores the input in the local player's buffer for rollback.
   * Message format: [type: uint8][tick: uint32][input: encoded]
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

    // Store in local player's input buffer
    const localBuffer = this.inputBuffers.get(this.playerId);
    if (localBuffer) {
      localBuffer.set(this.currentTick, input);
    }

    const inputSize = this.inputSchema.calcSize(input);
    const totalSize = GAME_MESSAGE_HEADER_SIZE + inputSize;
    this.sendBuffer.ensureCapacity(totalSize);

    writeGameHeader(
      this.sendBuffer.dataView,
      MessageType.INPUT,
      this.currentTick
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
}
