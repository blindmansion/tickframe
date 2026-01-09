import type { FieldType, Infer } from "./schema";
import { interpolate } from "./interpolation";
import type { ClientTransport } from "./transport";
import type { ClientBundle, RenderFn, TickFn } from "./types";

// =============================================================================
// Client Runtime
// =============================================================================

/**
 * ClientRuntime configuration options.
 */
export type ClientRuntimeOptions<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
> = ClientBundle<S, I, RenderContext> & {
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
};

// Default buffer size for input messages (can grow if needed)
const INPUT_BUFFER_SIZE = 1024;

/**
 * The ClientRuntime orchestrates the game loop, interpolation, and rendering.
 */
export class ClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
> {
  private readonly schema: S;
  private readonly inputSchema: I;
  readonly playerId: string;
  private readonly tickFn: TickFn<Infer<S>>;
  private readonly renderFn: RenderFn<Infer<S>, RenderContext>;
  private readonly renderContext: RenderContext;
  private readonly transport: ClientTransport;

  // Pre-allocated input buffer
  private inputBuffer: Uint8Array;
  private inputView: DataView;

  private currentTick = 0;
  private prevState: Infer<S>;
  private currState: Infer<S>;

  constructor(options: ClientRuntimeOptions<S, I, RenderContext>) {
    this.schema = options.schema;
    this.inputSchema = options.inputSchema;
    this.playerId = options.playerId;
    this.schema.assertValid(options.initialState);
    this.prevState = structuredClone(options.initialState);
    this.currState = structuredClone(options.initialState);
    this.tickFn = options.tick;
    this.renderFn = options.render;
    this.renderContext = options.renderContext;
    this.transport = options.transport;

    // Pre-allocate input buffer
    this.inputBuffer = new Uint8Array(INPUT_BUFFER_SIZE);
    this.inputView = new DataView(this.inputBuffer.buffer);
  }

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
   * Advance the simulation by one tick.
   * @throws {ValidationError} If the tick function produces invalid state.
   */
  doTick(): void {
    // Save current state as previous before advancing
    this.prevState = structuredClone(this.currState);
    this.tickFn(this.currentTick, this.currState);
    this.schema.assertValid(this.currState);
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
    this.renderFn(renderState, this.renderContext);
  }

  /**
   * Validate and send player input to the server.
   * @param input - The input to send (must match inputSchema).
   * @throws {ValidationError} If the input is invalid according to the schema.
   */
  sendInput(input: Infer<I>): void {
    // Validate the input
    this.inputSchema.assertValid(input);

    // Ensure buffer is large enough
    const inputSize = this.inputSchema.calcSize(input);
    if (inputSize > this.inputBuffer.length) {
      this.growInputBuffer(inputSize);
    }

    // Encode input
    const bytesWritten = this.inputSchema.encode(
      input,
      this.inputView,
      this.inputBuffer,
      0
    );

    // Send only the portion we wrote to
    this.transport.send(this.inputBuffer.subarray(0, bytesWritten));
  }

  /**
   * Grow the input buffer.
   */
  private growInputBuffer(minSize: number): void {
    const newSize = Math.max(minSize, this.inputBuffer.length * 2);
    this.inputBuffer = new Uint8Array(newSize);
    this.inputView = new DataView(this.inputBuffer.buffer);
  }
}
