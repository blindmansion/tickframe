import type { Clock } from "../clock";
import { DEFAULT_CLOCK } from "../clock";
import type { FieldType, Infer, Schema } from "../schema";
import type { ClientRuntime } from "../runtime/client";
import { TickSynchronizer } from "../network/sync";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Client Loop
// =============================================================================

/**
 * Configuration options for ClientLoop.
 */
export interface ClientLoopOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The client runtime to drive.
   */
  runtime: ClientRuntime<S, I, C, RenderContext>;

  /**
   * The clock to use for timing.
   * @default DEFAULT_CLOCK
   */
  clock?: Clock;

  /**
   * Tick synchronizer for managing client-server tick alignment.
   * If not provided, one will be created with default settings.
   */
  sync?: TickSynchronizer;

  /**
   * Callback to get the current input each tick.
   * Called once per tick when gathering input to send to the server.
   * Return undefined to skip sending input for this tick.
   *
   * If the game defines a `transformInput` function, this can return raw
   * browser input (any type). Otherwise, it should return the game's input type.
   */
  onInput?: () => unknown;

  /**
   * Callback invoked after each render frame.
   *
   * @param alpha - The interpolation alpha used for rendering.
   * @param dt - Delta time since last frame in milliseconds.
   */
  onFrame?: (alpha: number, dt: number) => void;

  /**
   * Callback invoked after each tick completes.
   *
   * @param tick - The tick number that just completed.
   */
  onTick?: (tick: number) => void;

  /**
   * How often to send ping messages in milliseconds.
   * @default 1000
   */
  pingInterval?: number;
}

/**
 * ClientLoop drives the client's game loop using requestAnimationFrame.
 *
 * It implements a fixed timestep with interpolation pattern:
 * - Ticks run at a fixed rate (determined by tickRate)
 * - Rendering runs every frame with interpolation between states
 * - Ping/pong messages maintain RTT measurements
 * - Tick synchronization keeps the client ahead of the server
 *
 * @example
 * ```ts
 * const runtime = createClientRuntime(definition, playerId, transport, ctx, config, options);
 *
 * const loop = new ClientLoop({
 *   runtime,
 *   onInput: () => ({
 *     moveX: keyboard.isDown("ArrowRight") ? 1 : keyboard.isDown("ArrowLeft") ? -1 : 0,
 *     moveY: keyboard.isDown("ArrowDown") ? 1 : keyboard.isDown("ArrowUp") ? -1 : 0,
 *   }),
 * });
 *
 * loop.start();
 * ```
 */
export class ClientLoop<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  private readonly runtime: ClientRuntime<S, I, C, RenderContext>;
  private readonly clock: Clock;
  private readonly sync: TickSynchronizer;
  private readonly msPerTick: number;
  private readonly pingInterval: number;

  private readonly onInput?: () => Infer<I> | undefined;
  private readonly onFrame?: (alpha: number, dt: number) => void;
  private readonly onTick?: (tick: number) => void;

  private _isRunning = false;
  private _isPaused = false;
  private rafId: number | undefined;

  // Fixed timestep accumulator
  private accumulator = 0;
  private lastFrameTime = 0;

  // Track last pong for ping measurement
  private lastProcessedPong: number | undefined;

  // After the first STATE arrives, warm-start the client tick to the synchronizer's
  // target tick once. This keeps inputs from being consistently late under latency,
  // without needing to run "extra ticks without time" every frame (which hurts render smoothness).
  private didWarmStart = false;

  constructor(options: ClientLoopOptions<S, I, C, RenderContext>) {
    this.runtime = options.runtime;
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.msPerTick = 1000 / this.runtime.getOptions().tickRate;
    this.pingInterval = options.pingInterval ?? 1000;

    this.sync =
      options.sync ??
      new TickSynchronizer({
        clock: this.clock,
        msPerTick: this.msPerTick,
      });

    this.onInput = options.onInput;
    this.onFrame = options.onFrame;
    this.onTick = options.onTick;
  }

  /**
   * Whether the loop is currently running.
   */
  get isRunning(): boolean {
    return this._isRunning;
  }

  /**
   * Whether the loop is currently paused.
   */
  get isPaused(): boolean {
    return this._isPaused;
  }

  /**
   * Get the tick synchronizer for RTT/jitter information.
   */
  getSynchronizer(): TickSynchronizer {
    return this.sync;
  }

  /**
   * Start the game loop.
   *
   * @throws Error if the loop is already running.
   */
  start(): void {
    if (this._isRunning) {
      throw new Error("ClientLoop is already running");
    }

    this._isRunning = true;
    this._isPaused = false;
    this.accumulator = 0;
    this.lastFrameTime = this.clock.now();
    this.lastProcessedPong = undefined;

    this.scheduleFrame();
  }

  /**
   * Stop the game loop.
   */
  stop(): void {
    this._isRunning = false;
    this._isPaused = false;

    if (this.rafId !== undefined) {
      cancelAnimationFrame(this.rafId);
      this.rafId = undefined;
    }
  }

  /**
   * Pause the game loop.
   * The loop remains "running" but stops executing frames.
   * Call resume() to continue.
   */
  pause(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    this._isPaused = true;

    if (this.rafId !== undefined) {
      cancelAnimationFrame(this.rafId);
      this.rafId = undefined;
    }
  }

  /**
   * Resume a paused game loop.
   */
  resume(): void {
    if (!this._isRunning || !this._isPaused) {
      return;
    }

    this._isPaused = false;
    this.lastFrameTime = this.clock.now();
    this.accumulator = 0; // Reset accumulator to prevent catch-up burst
    this.scheduleFrame();
  }

  /**
   * Schedule the next frame via requestAnimationFrame.
   */
  private scheduleFrame(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    this.rafId = requestAnimationFrame(() => {
      this.executeFrame();
    });
  }

  /**
   * Execute a single frame: handle timing, run ticks, and render.
   */
  private executeFrame(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    const now = this.clock.now();
    const dt = now - this.lastFrameTime;
    this.lastFrameTime = now;

    // Handle ping/pong for RTT measurement
    this.handlePingPong();

    // Wait for initial state from server
    if (!this.runtime.isReady) {
      this.scheduleFrame();
      return;
    }

    // One-time warm start: fast-forward the client tick to the sync target
    // before we begin normal fixed-timestep ticking.
    if (!this.didWarmStart && this.runtime.tick !== undefined) {
      const lastServerTick = this.runtime.lastServerTick;
      if (lastServerTick !== undefined) {
        const targetTick = this.sync.getTargetTick(lastServerTick);
        // Fast-forward with no inputs (this is just to establish lead).
        // Cap work per frame to avoid long stalls on extreme targets.
        const maxWarmTicks = 200;
        let steps = 0;
        while (
          this.runtime.tick !== undefined &&
          this.runtime.tick < targetTick &&
          steps < maxWarmTicks
        ) {
          this.runtime.doTick();
          steps++;
        }

        // Reset timing so interpolation starts cleanly after warm-start.
        this.accumulator = 0;
        this.lastFrameTime = this.clock.now();
      }

      this.didWarmStart = true;
    }

    // Add time to accumulator
    this.accumulator += dt;

    // Cap accumulator to prevent spiral of death
    const maxAccumulator = this.msPerTick * 5;
    if (this.accumulator > maxAccumulator) {
      this.accumulator = maxAccumulator;
    }

    // Determine how many ticks to run based on synchronization
    const { ticksToRun } = this.sync.getTicksToRun(
      this.runtime.tick!,
      this.runtime.lastServerTick
    );

    // Run ticks
    let ticksExecuted = 0;
    while (this.accumulator >= this.msPerTick && ticksExecuted < ticksToRun) {
      // Gather and send input before each tick
      const rawInput = this.onInput?.();
      if (rawInput !== undefined) {
        // Transform raw input to game input (passes through if no transform defined)
        const input = this.runtime.transformInput(rawInput);
        this.runtime.sendInput(input);
      }

      // Execute tick
      const tickNumber = this.runtime.tick!;
      this.runtime.doTick();
      this.onTick?.(tickNumber);

      this.accumulator -= this.msPerTick;
      ticksExecuted++;
    }

    // Calculate interpolation alpha
    // alpha = how far we are between prevState and currState
    // 0 = render prevState, 1 = render currState
    const alpha = Math.min(1, Math.max(0, this.accumulator / this.msPerTick));

    // Render with interpolation
    this.runtime.doRender(alpha);
    this.onFrame?.(alpha, dt);

    // Schedule next frame
    this.scheduleFrame();
  }

  /**
   * Handle ping/pong for RTT measurement.
   */
  private handlePingPong(): void {
    // Process pong if we have a new one
    const pongTimestamp = this.runtime.lastPongTimestamp;
    if (
      pongTimestamp !== undefined &&
      pongTimestamp !== this.lastProcessedPong
    ) {
      this.sync.onPongReceived(pongTimestamp);
      this.lastProcessedPong = pongTimestamp;
    }

    // Send ping if needed
    if (this.sync.shouldSendPing(this.pingInterval)) {
      this.runtime.sendPing(this.sync.createPingTimestamp());
    }
  }

  /**
   * Get the client runtime.
   */
  getRuntime(): ClientRuntime<S, I, C, RenderContext> {
    return this.runtime;
  }
}
