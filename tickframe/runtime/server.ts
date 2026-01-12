import { InputBuffer } from "../buffers";
import type { Clock } from "../clock";
import { DEFAULT_CLOCK } from "../clock";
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
import type { ServerTransport } from "../network/transport";
import type {
  ApplyInputFn,
  OnJoinFn,
  OnLeaveFn,
  PlayerInput,
  RuntimeOptions,
  TickFn,
} from "./types";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Server Runtime
// =============================================================================

/**
 * ServerRuntime configuration options.
 */
export interface ServerRuntimeOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C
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
   * The game configuration (immutable for the duration of the game).
   */
  config: C;

  /**
   * The initial game state (already created from config).
   */
  initialState: Infer<S>;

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
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<S, C>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<S, C>;

  /**
   * The transport for network communication.
   */
  transport: ServerTransport;

  /**
   * Framework-defined runtime options.
   */
  options: RuntimeOptions;

  /**
   * The clock for timing.
   * @default DEFAULT_CLOCK
   */
  clock?: Clock;
}

/**
 * The ServerRuntime orchestrates the game loop and network communication.
 */
export class ServerRuntime<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  private readonly config: C;
  private readonly options: RuntimeOptions;
  private readonly clock: Clock;
  private readonly applyInputFn: ApplyInputFn<S, Infer<I>, C>;
  private readonly tickFn: TickFn<S, C>;
  private readonly onJoinFn: OnJoinFn<S, C>;
  private readonly onLeaveFn: OnLeaveFn<S, C>;
  private readonly transport: ServerTransport;

  // Pre-allocated buffer for encoding outgoing messages
  private readonly sendBuffer: SendBuffer;

  private currentTick = 0;
  private state: Infer<S>;

  // Buffered joins/leaves to process at next tick (for determinism)
  private pendingJoins: string[] = [];
  private pendingLeaves: string[] = [];

  // Per-player input buffers (indexed by tick)
  private readonly inputBuffers = new Map<string, InputBuffer<Infer<I>>>();

  constructor(opts: ServerRuntimeOptions<S, I, C>) {
    this.schema = opts.schema;
    this.inputSchema = opts.inputSchema;
    this.config = opts.config;
    this.options = opts.options;
    this.clock = opts.clock ?? DEFAULT_CLOCK;
    this.schema.assertValid(opts.initialState);
    this.state = opts.initialState;
    this.applyInputFn = opts.applyInput;
    this.tickFn = opts.tick;
    this.onJoinFn = opts.onJoin;
    this.onLeaveFn = opts.onLeave;
    this.transport = opts.transport;

    // Pre-allocate send buffer
    this.sendBuffer = new SendBuffer();

    // Listen for incoming input messages
    this.transport.on("message", this.handleMessage.bind(this));
  }

  /**
   * Handle incoming message from transport.
   * Message format: [type: uint8][...payload]
   * The playerId is provided by the transport (connection-based).
   */
  private handleMessage(playerId: string, data: Uint8Array): void {
    if (data.length < MESSAGE_TYPE_SIZE) {
      return; // Invalid message
    }

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const messageType = view.getUint8(0);

    switch (messageType) {
      case MessageType.INPUT:
        this.handleInputMessage(playerId, view, data);
        break;
      case MessageType.PING:
        this.handlePingMessage(playerId, view);
        break;
      // Ignore unknown message types
    }
  }

  /**
   * Handle incoming input message.
   * Format: [type: uint8][tick: uint32][timestamp: float64][input: encoded]
   */
  private handleInputMessage(
    playerId: string,
    view: DataView,
    data: Uint8Array
  ): void {
    // Read tick and timestamp from header
    const { tick: inputTick, timestamp } = readGameHeader(view);

    // Decode input starting after full header
    const { value: input } = this.inputSchema.decode(
      view,
      data,
      GAME_MESSAGE_HEADER_SIZE
    );

    // Validate the input
    this.inputSchema.assertValid(input);

    // Store in player's input buffer at the tick specified by the client
    const buffer = this.inputBuffers.get(playerId);
    if (buffer) {
      buffer.set(inputTick, input, timestamp);
    }
  }

  /**
   * Handle incoming ping message by responding with a pong.
   * Format: [type: uint8][timestamp: float64]
   */
  private handlePingMessage(playerId: string, view: DataView): void {
    // Read timestamp from ping and send pong with same timestamp
    this.sendPong(playerId, readPingPongTimestamp(view));
  }

  /**
   * Send a pong message to a specific player.
   * Format: [type: uint8][timestamp: float64]
   */
  private sendPong(playerId: string, timestamp: number): void {
    this.sendBuffer.ensureCapacity(PING_PONG_SIZE);
    writePingPong(this.sendBuffer.dataView, MessageType.PONG, timestamp);
    this.transport.sendTo(playerId, this.sendBuffer.slice(0, PING_PONG_SIZE));
  }

  /**
   * Buffer a player join to be processed at the next tick.
   * Joins are sorted by playerId for deterministic processing.
   * Creates an input buffer for the player.
   * @param playerId - The ID of the joining player.
   */
  playerJoined(playerId: string): void {
    this.pendingJoins.push(playerId);

    // Create input buffer for this player if not already present
    if (!this.inputBuffers.has(playerId)) {
      this.inputBuffers.set(playerId, new InputBuffer());
    }
  }

  /**
   * Buffer a player leave to be processed at the next tick.
   * Leaves are sorted by playerId for deterministic processing.
   * Removes the player's input buffer.
   * @param playerId - The ID of the leaving player.
   */
  playerLeft(playerId: string): void {
    this.pendingLeaves.push(playerId);

    // Remove input buffer for this player
    this.inputBuffers.delete(playerId);
  }

  /**
   * Get the input buffer for a specific player.
   * Returns undefined if the player hasn't joined.
   */
  getInputBuffer(playerId: string): InputBuffer<Infer<I>> | undefined {
    return this.inputBuffers.get(playerId);
  }

  /**
   * Get all player IDs that have input buffers.
   */
  getPlayerIds(): string[] {
    return Array.from(this.inputBuffers.keys());
  }

  /**
   * The current tick number.
   */
  get tick(): number {
    return this.currentTick;
  }

  /**
   * Get the current state.
   */
  getState(): Infer<S> {
    return this.state;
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
   * Advance the simulation by one tick.
   * Processes pending joins and leaves (sorted), then applies inputs, then runs the tick function.
   * Broadcasts the updated state to all players.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    // Process pending joins in sorted order for determinism
    if (this.pendingJoins.length > 0) {
      this.pendingJoins.sort();
      for (const playerId of this.pendingJoins) {
        // Cast to TickView - at runtime the underlying state is the same object
        this.onJoinFn(playerId, this.state as Parameters<OnJoinFn<S, C>>[1], this.config);
      }
      this.pendingJoins = [];
    }

    // Process pending leaves in sorted order for determinism
    if (this.pendingLeaves.length > 0) {
      this.pendingLeaves.sort();
      for (const playerId of this.pendingLeaves) {
        // Cast to TickView - at runtime the underlying state is the same object
        this.onLeaveFn(playerId, this.state as Parameters<OnLeaveFn<S, C>>[1], this.config);
      }
      this.pendingLeaves = [];
    }

    // Gather inputs for this tick, sorted by playerId for determinism
    const inputs: PlayerInput<Infer<I>>[] = [];
    for (const [playerId, buffer] of this.inputBuffers) {
      const input = buffer.get(this.currentTick);
      if (input !== undefined) {
        inputs.push({ playerId, input });
      }
    }
    inputs.sort((a, b) => a.playerId.localeCompare(b.playerId));

    // Apply each input (clientAuth state mutations)
    // Cast to ApplyInputView - at runtime the underlying state is the same object
    for (const { playerId, input } of inputs) {
      this.applyInputFn(playerId, input, this.state as Parameters<ApplyInputFn<S, Infer<I>, C>>[2], this.config);
    }

    // Run the tick function (server-authoritative state mutations)
    // Cast to TickView - at runtime the underlying state is the same object
    this.tickFn(this.currentTick, this.state as Parameters<TickFn<S, C>>[1], this.config);
    this.schema.assertValid(this.state);

    // Broadcast state to all players
    this.broadcastState();

    this.currentTick++;
  }

  /**
   * Encode and broadcast the current state to all connected players.
   * Message format: [type: uint8][tick: uint32][timestamp: float64][state: encoded]
   */
  private broadcastState(): void {
    const stateSize = this.schema.calcSize(this.state);
    const totalSize = GAME_MESSAGE_HEADER_SIZE + stateSize;
    this.sendBuffer.ensureCapacity(totalSize);

    writeGameHeader(
      this.sendBuffer.dataView,
      MessageType.STATE,
      this.currentTick,
      this.clock.now()
    );

    const bytesWritten = this.schema.encode(
      this.state,
      this.sendBuffer.dataView,
      this.sendBuffer.bytes,
      GAME_MESSAGE_HEADER_SIZE
    );

    this.transport.broadcast(
      this.sendBuffer.slice(0, GAME_MESSAGE_HEADER_SIZE + bytesWritten)
    );
  }
}
