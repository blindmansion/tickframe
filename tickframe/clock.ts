// =============================================================================
// Clock Interface
// =============================================================================

/**
 * A clock provides the current time in milliseconds.
 * This abstraction allows for dependency injection of time,
 * enabling deterministic testing of time-dependent code.
 */
export interface Clock {
  /**
   * Returns the current time in milliseconds.
   * The absolute value doesn't matter - only relative differences are used.
   */
  now(): number;
}

/**
 * The default clock using performance.now().
 * Use this in production for high-resolution timing.
 */
export const DEFAULT_CLOCK: Clock = {
  now: () => performance.now(),
};

// =============================================================================
// Manual Clock (for Testing)
// =============================================================================

/**
 * A manually-controlled clock for deterministic testing.
 * Time only advances when you explicitly call advance() or set().
 *
 * @example
 * ```ts
 * const clock = new ManualClock();
 * expect(clock.now()).toBe(0);
 *
 * clock.advance(100);
 * expect(clock.now()).toBe(100);
 *
 * clock.set(500);
 * expect(clock.now()).toBe(500);
 * ```
 */
export class ManualClock implements Clock {
  private _now = 0;

  /**
   * Create a new ManualClock.
   * @param initialTime - Optional starting time in milliseconds (default: 0)
   */
  constructor(initialTime = 0) {
    this._now = initialTime;
  }

  /**
   * Get the current time.
   */
  now(): number {
    return this._now;
  }

  /**
   * Advance time by the given number of milliseconds.
   * @param ms - Milliseconds to advance (must be non-negative)
   */
  advance(ms: number): void {
    if (ms < 0) {
      throw new Error("Cannot advance time by a negative amount");
    }
    this._now += ms;
  }

  /**
   * Set time to a specific value.
   * @param ms - The new time in milliseconds (must be non-negative)
   */
  set(ms: number): void {
    if (ms < 0) {
      throw new Error("Cannot set time to a negative value");
    }
    this._now = ms;
  }
}
