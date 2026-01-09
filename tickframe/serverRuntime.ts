import type { FieldType, Infer } from "./schema";
import type { ServerTransport } from "./transport";
import type { OnJoinFn, ServerBundle, TickFn } from "./types";

// =============================================================================
// Server Runtime
// =============================================================================

/**
 * ServerRuntime configuration options.
 */
export type ServerRuntimeOptions<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>
> = ServerBundle<S, I> & {
  /**
   * The transport for network communication.
   */
  transport: ServerTransport;
};

/**
 * The ServerRuntime orchestrates the game loop and network communication.
 */
export class ServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  private readonly tickFn: TickFn<Infer<S>>;
  private readonly onJoinFn: OnJoinFn<Infer<S>>;
  private readonly transport: ServerTransport;

  private currentTick = 0;
  private state: Infer<S>;

  // Buffered joins to process at next tick (for determinism)
  private pendingJoins: string[] = [];

  constructor(options: ServerRuntimeOptions<S, I>) {
    this.schema = options.schema;
    this.inputSchema = options.inputSchema;
    this.schema.assertValid(options.initialState);
    this.state = options.initialState;
    this.tickFn = options.tick;
    this.onJoinFn = options.onJoin;
    this.transport = options.transport;

    // Listen for incoming input messages
    this.transport.on("message", this.handleMessage.bind(this));
  }

  /**
   * Handle incoming message from transport.
   * The playerId is provided by the transport (connection-based).
   */
  private handleMessage(playerId: string, data: Uint8Array): void {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);

    // Decode input
    const { value: input } = this.inputSchema.decode(view, data, 0);

    // Validate the input
    this.inputSchema.assertValid(input);

    // TODO: Do something with playerId and input
    void playerId;
    void input;
  }

  /**
   * Buffer a player join to be processed at the next tick.
   * Joins are sorted by playerId for deterministic processing.
   * @param playerId - The ID of the joining player.
   */
  playerJoined(playerId: string): void {
    this.pendingJoins.push(playerId);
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
   * Advance the simulation by one tick.
   * Processes pending joins (sorted) before running the tick function.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    // Process pending joins in sorted order for determinism
    if (this.pendingJoins.length > 0) {
      this.pendingJoins.sort();
      for (const playerId of this.pendingJoins) {
        this.onJoinFn(playerId, this.state);
      }
      this.pendingJoins = [];
    }

    this.tickFn(this.currentTick, this.state);
    this.schema.assertValid(this.state);
    this.currentTick++;
  }
}
