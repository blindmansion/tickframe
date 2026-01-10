import { InputBuffer } from "./buffers";
import type { FieldType, Infer } from "./schema";
import type { ServerTransport } from "./transport";
import type { OnJoinFn, OnLeaveFn, PlayerInput, TickFn } from "./types";

// =============================================================================
// Server Runtime
// =============================================================================

// Default buffer size for outgoing messages (can grow if needed)
const SEND_BUFFER_SIZE = 4096;

// Size of the tick header in messages (uint32)
const TICK_HEADER_SIZE = 4;

/**
 * ServerRuntime configuration options.
 */
export interface ServerRuntimeOptions<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>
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
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<Infer<S>, Infer<C>>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<Infer<S>, Infer<C>>;

  /**
   * The transport for network communication.
   */
  transport: ServerTransport;
}

/**
 * The ServerRuntime orchestrates the game loop and network communication.
 */
export class ServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  private readonly configSchema: C;
  private readonly config: Infer<C>;
  private readonly tickFn: TickFn<Infer<S>, Infer<I>, Infer<C>>;
  private readonly onJoinFn: OnJoinFn<Infer<S>, Infer<C>>;
  private readonly onLeaveFn: OnLeaveFn<Infer<S>, Infer<C>>;
  private readonly transport: ServerTransport;

  // Pre-allocated buffer for encoding outgoing messages
  private sendBuffer: Uint8Array;
  private sendView: DataView;

  private currentTick = 0;
  private state: Infer<S>;

  // Buffered joins/leaves to process at next tick (for determinism)
  private pendingJoins: string[] = [];
  private pendingLeaves: string[] = [];

  // Per-player input buffers (indexed by tick)
  private readonly inputBuffers = new Map<string, InputBuffer<Infer<I>>>();

  constructor(options: ServerRuntimeOptions<S, I, C>) {
    this.schema = options.schema;
    this.inputSchema = options.inputSchema;
    this.configSchema = options.configSchema;
    this.config = options.config;
    this.schema.assertValid(options.initialState);
    this.state = options.initialState;
    this.tickFn = options.tick;
    this.onJoinFn = options.onJoin;
    this.onLeaveFn = options.onLeave;
    this.transport = options.transport;

    // Pre-allocate send buffer
    this.sendBuffer = new Uint8Array(SEND_BUFFER_SIZE);
    this.sendView = new DataView(this.sendBuffer.buffer);

    // Listen for incoming input messages
    this.transport.on("message", this.handleMessage.bind(this));
  }

  /**
   * Handle incoming message from transport.
   * Message format: [tick: uint32][input: encoded]
   * The playerId is provided by the transport (connection-based).
   */
  private handleMessage(playerId: string, data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

    // Read tick from header
    const inputTick = view.getUint32(0, true);

    // Decode input starting after tick header
    const { value: input } = this.inputSchema.decode(
      view,
      data,
      TICK_HEADER_SIZE
    );

    // Validate the input
    this.inputSchema.assertValid(input);

    // Store in player's input buffer at the tick specified by the client
    const buffer = this.inputBuffers.get(playerId);
    if (buffer) {
      buffer.set(inputTick, input);
    }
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
  getConfig(): Infer<C> {
    return this.config;
  }

  /**
   * Advance the simulation by one tick.
   * Processes pending joins and leaves (sorted) before running the tick function.
   * Broadcasts the updated state to all players.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    // Process pending joins in sorted order for determinism
    if (this.pendingJoins.length > 0) {
      this.pendingJoins.sort();
      for (const playerId of this.pendingJoins) {
        this.onJoinFn(playerId, this.state, this.config);
      }
      this.pendingJoins = [];
    }

    // Process pending leaves in sorted order for determinism
    if (this.pendingLeaves.length > 0) {
      this.pendingLeaves.sort();
      for (const playerId of this.pendingLeaves) {
        this.onLeaveFn(playerId, this.state, this.config);
      }
      this.pendingLeaves = [];
    }

    // Build inputs array for this tick, sorted by playerId for determinism
    const inputs: PlayerInput<Infer<I>>[] = [];
    for (const [playerId, buffer] of this.inputBuffers) {
      const input = buffer.get(this.currentTick);
      if (input !== undefined) {
        inputs.push({ playerId, input });
      }
    }
    inputs.sort((a, b) => a.playerId.localeCompare(b.playerId));

    this.tickFn(this.currentTick, this.state, inputs, this.config);
    this.schema.assertValid(this.state);

    // Broadcast state to all players
    this.broadcastState();

    this.currentTick++;
  }

  /**
   * Encode and broadcast the current state to all connected players.
   * Message format: [tick: uint32][state: encoded]
   */
  private broadcastState(): void {
    // Ensure send buffer is large enough (tick header + state)
    const stateSize = this.schema.calcSize(this.state);
    const totalSize = TICK_HEADER_SIZE + stateSize;
    if (totalSize > this.sendBuffer.length) {
      this.growSendBuffer(totalSize);
    }

    // Write tick header
    this.sendView.setUint32(0, this.currentTick, true);

    // Encode state after tick header
    const bytesWritten = this.schema.encode(
      this.state,
      this.sendView,
      this.sendBuffer,
      TICK_HEADER_SIZE
    );

    // Broadcast tick header + state to all players
    this.transport.broadcast(
      this.sendBuffer.subarray(0, TICK_HEADER_SIZE + bytesWritten)
    );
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
