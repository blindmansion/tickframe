import type { Clock } from "../clock";
import { DEFAULT_CLOCK } from "../clock";
import type { FieldType, Schema } from "../schema";
import type { ServerRuntime } from "../runtime/server";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Server Loop
// =============================================================================

/**
 * Configuration options for ServerLoop.
 */
export interface ServerLoopOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C
> {
  /**
   * The server runtime to drive.
   */
  runtime: ServerRuntime<S, I, C>;

  /**
   * The clock to use for timing.
   * @default DEFAULT_CLOCK
   */
  clock?: Clock;

  /**
   * Callback invoked after each tick completes.
   * Useful for logging, metrics, or persistence.
   *
   * @param tick - The tick number that just completed.
   * @param duration - How long the tick took in milliseconds.
   */
  onTick?: (tick: number, duration: number) => void;

  /**
   * Callback invoked when the loop stops.
   * Called after the final tick completes (if any).
   */
  onStop?: () => void;
}

/**
 * ServerLoop drives the server's tick loop at a fixed rate.
 *
 * It handles:
 * - Running ticks at the configured tick rate
 * - Drift correction to maintain accurate timing
 * - Graceful shutdown (waits for current tick to complete)
 * - Pause/resume functionality
 *
 * @example
 * ```ts
 * const runtime = createServerRuntime(definition, transport, config, options);
 * const loop = new ServerLoop({ runtime });
 *
 * loop.start();
 *
 * // Later, when shutting down
 * await loop.stop();
 * ```
 */
export class ServerLoop<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C
> {
  private readonly runtime: ServerRuntime<S, I, C>;
  private readonly clock: Clock;
  private readonly msPerTick: number;
  private readonly onTick?: (tick: number, duration: number) => void;
  private readonly onStop?: () => void;

  private intervalId: ReturnType<typeof setInterval> | undefined;
  private _isRunning = false;
  private _isPaused = false;

  // For drift correction
  private expectedNextTick = 0;

  constructor(options: ServerLoopOptions<S, I, C>) {
    this.runtime = options.runtime;
    this.clock = options.clock ?? DEFAULT_CLOCK;
    this.msPerTick = 1000 / this.runtime.getOptions().tickRate;
    this.onTick = options.onTick;
    this.onStop = options.onStop;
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
   * Start the tick loop.
   *
   * @throws Error if the loop is already running.
   */
  start(): void {
    if (this._isRunning) {
      throw new Error("ServerLoop is already running");
    }

    this._isRunning = true;
    this._isPaused = false;
    this.expectedNextTick = this.clock.now() + this.msPerTick;

    this.scheduleNextTick();
  }

  /**
   * Stop the tick loop gracefully.
   *
   * Returns a promise that resolves after the current tick (if any) completes.
   */
  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (!this._isRunning) {
        resolve();
        return;
      }

      this._isRunning = false;
      this._isPaused = false;

      if (this.intervalId !== undefined) {
        clearTimeout(this.intervalId);
        this.intervalId = undefined;
      }

      this.onStop?.();
      resolve();
    });
  }

  /**
   * Pause the tick loop.
   * The loop remains "running" but stops executing ticks.
   * Call resume() to continue.
   */
  pause(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    this._isPaused = true;

    if (this.intervalId !== undefined) {
      clearTimeout(this.intervalId);
      this.intervalId = undefined;
    }
  }

  /**
   * Resume a paused tick loop.
   */
  resume(): void {
    if (!this._isRunning || !this._isPaused) {
      return;
    }

    this._isPaused = false;
    this.expectedNextTick = this.clock.now() + this.msPerTick;
    this.scheduleNextTick();
  }

  /**
   * Schedule the next tick with drift correction.
   */
  private scheduleNextTick(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    const now = this.clock.now();
    const delay = Math.max(0, this.expectedNextTick - now);

    this.intervalId = setTimeout(() => {
      this.executeTick();
    }, delay);
  }

  /**
   * Execute a single tick and schedule the next one.
   */
  private executeTick(): void {
    if (!this._isRunning || this._isPaused) {
      return;
    }

    const tickStart = this.clock.now();
    const tickNumber = this.runtime.tick;

    // Run the tick
    this.runtime.doTick();

    const tickEnd = this.clock.now();
    const duration = tickEnd - tickStart;

    // Notify callback
    this.onTick?.(tickNumber, duration);

    // Calculate next expected tick time with drift correction
    this.expectedNextTick += this.msPerTick;

    // If we've fallen behind significantly, reset the expected time
    // to prevent a "catch-up" burst of ticks
    const now = this.clock.now();
    if (this.expectedNextTick < now - this.msPerTick * 2) {
      this.expectedNextTick = now + this.msPerTick;
    }

    // Schedule next tick
    this.scheduleNextTick();
  }

  /**
   * Get the server runtime.
   */
  getRuntime(): ServerRuntime<S, I, C> {
    return this.runtime;
  }
}
