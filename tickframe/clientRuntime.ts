import { InputBuffer, StateBuffer } from "./buffers";
import { interpolate } from "./interpolation";
import {
  MessageType,
  MESSAGE_TYPE_SIZE,
  GAME_MESSAGE_HEADER_SIZE,
  PING_PONG_SIZE,
} from "./messages";
import type { FieldType, Infer } from "./schema";
import type { ClientTransport } from "./transport";
import type { PlayerInput, RenderFn, TickFn } from "./types";

// =============================================================================
// Client Runtime
// =============================================================================

/**
 * ClientRuntime configuration options.
 */
export interface ClientRuntimeOptions<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>,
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
   * The schema defining the game configuration.
   */
  configSchema: C;

  /**
   * The game configuration (validated, immutable).
   */
  config: Infer<C>;

  /**
   * The initial game state (already created from config).
   */
  initialState: Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>, Infer<C>>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<Infer<S>, RenderContext, Infer<C>>;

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
}

// Default buffer size for outgoing messages (can grow if needed)
const SEND_BUFFER_SIZE = 2048;

/**
 * The ClientRuntime orchestrates the game loop, interpolation, and rendering.
 */
export class ClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>,
  RenderContext
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  private readonly configSchema: C;
  private readonly config: Infer<C>;
  readonly playerId: string;
  private readonly tickFn: TickFn<Infer<S>, Infer<I>, Infer<C>>;
  private readonly renderFn: RenderFn<Infer<S>, RenderContext, Infer<C>>;
  private readonly renderContext: RenderContext;
  private readonly transport: ClientTransport;

  // Pre-allocated buffer for encoding outgoing messages
  private sendBuffer: Uint8Array;
  private sendView: DataView;

  private currentTick = 0;
  private prevState: Infer<S>;
  private currState: Infer<S>;

  // State history for rollback/reconciliation
  private readonly stateBuffer: StateBuffer<Infer<S>>;

  // Per-player input buffers (indexed by tick)
  private readonly inputBuffers = new Map<string, InputBuffer<Infer<I>>>();

  constructor(options: ClientRuntimeOptions<S, I, C, RenderContext>) {
    this.schema = options.schema;
    this.inputSchema = options.inputSchema;
    this.configSchema = options.configSchema;
    this.config = options.config;
    this.playerId = options.playerId;
    this.schema.assertValid(options.initialState);
    this.prevState = structuredClone(options.initialState);
    this.currState = structuredClone(options.initialState);
    this.tickFn = options.tick;
    this.renderFn = options.render;
    this.renderContext = options.renderContext;
    this.transport = options.transport;

    // Pre-allocate send buffer
    this.sendBuffer = new Uint8Array(SEND_BUFFER_SIZE);
    this.sendView = new DataView(this.sendBuffer.buffer);

    // Initialize state buffer
    this.stateBuffer = new StateBuffer(this.schema);

    // Create input buffer for local player
    this.inputBuffers.set(this.playerId, new InputBuffer());

    // Listen for incoming state messages
    this.transport.on("message", this.handleMessage.bind(this));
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
   */
  private handleStateMessage(view: DataView, data: Uint8Array): void {
    // Read tick from header (after type byte)
    const serverTick = view.getUint32(MESSAGE_TYPE_SIZE, true);

    // Decode state starting after full header
    const { value: state } = this.schema.decode(
      view,
      data,
      GAME_MESSAGE_HEADER_SIZE
    );

    // Validate the state
    this.schema.assertValid(state);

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
    const timestamp = view.getFloat64(MESSAGE_TYPE_SIZE, true);
    this._lastPongTimestamp = timestamp;
  }

  private _lastServerTick: number | undefined;
  private _lastPongTimestamp: number | undefined;

  /**
   * The current tick number.
   */
  get tick(): number {
    return this.currentTick;
  }

  /**
   * Get the current state (post-tick).
   */
  getState(): Infer<S> {
    return this.currState;
  }

  /**
   * Get the previous state (pre-tick).
   */
  getPrevState(): Infer<S> {
    return this.prevState;
  }

  /**
   * Get the game configuration.
   */
  getConfig(): Infer<C> {
    return this.config;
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
   * Saves state to buffer for potential rollback.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    // Save current state as previous before advancing
    this.prevState = structuredClone(this.currState);

    // Build inputs array for this tick (client only has local player's input)
    const inputs: PlayerInput<Infer<I>>[] = [];
    const localInput = this.inputBuffers
      .get(this.playerId)
      ?.get(this.currentTick);
    if (localInput !== undefined) {
      inputs.push({ playerId: this.playerId, input: localInput });
    }

    this.tickFn(this.currentTick, this.currState, inputs, this.config);
    this.schema.assertValid(this.currState);

    // Save state to buffer for rollback/reconciliation
    this.stateBuffer.save(this.currentTick, this.currState);

    this.currentTick++;
  }

  /**
   * Render the current frame with interpolation.
   * @param alpha - Interpolation factor between previous and current state (0-1).
   *                0 = render prevState, 1 = render currState.
   */
  doRender(alpha: number): void {
    const renderState = interpolate(
      this.schema,
      this.prevState,
      this.currState,
      alpha
    );
    this.renderFn(this.playerId, renderState, this.renderContext, this.config);
  }

  /**
   * Validate and send player input to the server.
   * Also stores the input in the local player's buffer for rollback.
   * Message format: [type: uint8][tick: uint32][input: encoded]
   * @param input - The input to send (must match inputSchema).
   * @throws {ValidationError} If the input is invalid according to the schema.
   */
  sendInput(input: Infer<I>): void {
    // Validate the input
    this.inputSchema.assertValid(input);

    // Store in local player's input buffer
    const localBuffer = this.inputBuffers.get(this.playerId);
    if (localBuffer) {
      localBuffer.set(this.currentTick, input);
    }

    // Ensure send buffer is large enough (header + input)
    const inputSize = this.inputSchema.calcSize(input);
    const totalSize = GAME_MESSAGE_HEADER_SIZE + inputSize;
    if (totalSize > this.sendBuffer.length) {
      this.growSendBuffer(totalSize);
    }

    // Write message type
    this.sendView.setUint8(0, MessageType.INPUT);

    // Write tick (after type byte)
    this.sendView.setUint32(MESSAGE_TYPE_SIZE, this.currentTick, true);

    // Encode input after header
    const bytesWritten = this.inputSchema.encode(
      input,
      this.sendView,
      this.sendBuffer,
      GAME_MESSAGE_HEADER_SIZE
    );

    // Send complete message
    this.transport.send(
      this.sendBuffer.subarray(0, GAME_MESSAGE_HEADER_SIZE + bytesWritten)
    );
  }

  /**
   * Send a ping message to the server.
   * The server will respond with a pong containing the same timestamp.
   * Message format: [type: uint8][timestamp: float64]
   * @param timestamp - The timestamp to include in the ping (e.g., performance.now())
   */
  sendPing(timestamp: number): void {
    // Ensure send buffer is large enough
    if (PING_PONG_SIZE > this.sendBuffer.length) {
      this.growSendBuffer(PING_PONG_SIZE);
    }

    // Write message type
    this.sendView.setUint8(0, MessageType.PING);

    // Write timestamp
    this.sendView.setFloat64(MESSAGE_TYPE_SIZE, timestamp, true);

    // Send ping message
    this.transport.send(this.sendBuffer.subarray(0, PING_PONG_SIZE));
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
   * Grow the send buffer.
   */
  private growSendBuffer(minSize: number): void {
    const newSize = Math.max(minSize, this.sendBuffer.length * 2);
    this.sendBuffer = new Uint8Array(newSize);
    this.sendView = new DataView(this.sendBuffer.buffer);
  }
}
