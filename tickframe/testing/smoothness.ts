/**
 * Smoothness Recorder - Tracks numeric values over time and computes motion quality metrics.
 *
 * Use this to measure how "smooth" visual elements appear during gameplay.
 * Higher jitter scores and discontinuity counts indicate choppy or corrective motion.
 *
 * @example
 * ```ts
 * const recorder = new SmoothnessRecorder({ windowSize: 60 });
 *
 * // During gameplay loop:
 * recorder.record(timestamp, player.x);
 *
 * // After test:
 * const metrics = recorder.getMetrics();
 * expect(metrics.jitterScore).toBeLessThan(0.1);
 * expect(metrics.discontinuityCount).toBe(0);
 * ```
 */

// =============================================================================
// Types
// =============================================================================

export interface SmoothnessMetrics {
  /** Number of samples recorded */
  sampleCount: number;

  /** Average velocity (units per millisecond) */
  averageVelocity: number;

  /** Maximum absolute velocity observed */
  maxVelocity: number;

  /** Average acceleration (velocity change per millisecond) */
  averageAcceleration: number;

  /** Maximum absolute acceleration observed */
  maxAcceleration: number;

  /**
   * Jitter score: standard deviation of velocity.
   * Low values (< 0.1) indicate smooth, consistent motion.
   * High values indicate erratic or corrective motion.
   */
  jitterScore: number;

  /** Number of sudden jumps exceeding the discontinuity threshold */
  discontinuityCount: number;

  /** Largest single-frame position change */
  maxDiscontinuity: number;

  /** Total distance traveled */
  totalDistance: number;
}

export interface SmoothnessRecorderOptions {
  /**
   * Number of samples to keep in the rolling window.
   * Default: 128 (about 2 seconds at 60fps)
   */
  windowSize?: number;

  /**
   * Velocity threshold for detecting discontinuities (units per ms).
   * Values that change faster than this are flagged as teleports/corrections.
   * Default: Infinity (no discontinuity detection)
   */
  discontinuityThreshold?: number;
}

interface Sample {
  timestamp: number;
  value: number;
}

// =============================================================================
// SmoothnessRecorder
// =============================================================================

/**
 * Records a stream of numeric values and computes smoothness metrics.
 *
 * Useful for testing:
 * - Player position smoothness during prediction/correction
 * - Camera movement quality
 * - Animation interpolation quality
 * - Any time-varying numeric value
 */
export class SmoothnessRecorder {
  private readonly windowSize: number;
  private readonly discontinuityThreshold: number;
  private readonly samples: Sample[] = [];

  // Running statistics
  private velocitySum = 0;
  private velocitySquaredSum = 0;
  private accelerationSum = 0;
  private maxVelocity = 0;
  private maxAcceleration = 0;
  private maxDiscontinuity = 0;
  private discontinuityCount = 0;
  private totalDistance = 0;
  private velocityCount = 0;
  private accelerationCount = 0;

  // Previous values for derivative computation
  private lastVelocity: number | undefined;

  constructor(options: SmoothnessRecorderOptions = {}) {
    this.windowSize = options.windowSize ?? 128;
    this.discontinuityThreshold = options.discontinuityThreshold ?? Infinity;
  }

  /**
   * Record a sample at the given timestamp.
   *
   * @param timestamp - Time in milliseconds
   * @param value - The numeric value to track
   */
  record(timestamp: number, value: number): void {
    const sample: Sample = { timestamp, value };

    // Compute derivatives if we have a previous sample
    if (this.samples.length > 0) {
      const prev = this.samples[this.samples.length - 1];
      const dt = timestamp - prev.timestamp;

      if (dt > 0) {
        const delta = value - prev.value;
        const velocity = delta / dt;
        const absVelocity = Math.abs(velocity);

        // Track velocity stats
        this.velocitySum += velocity;
        this.velocitySquaredSum += velocity * velocity;
        this.velocityCount++;
        this.totalDistance += Math.abs(delta);

        if (absVelocity > this.maxVelocity) {
          this.maxVelocity = absVelocity;
        }

        // Detect discontinuities
        if (absVelocity > this.discontinuityThreshold) {
          this.discontinuityCount++;
        }
        if (Math.abs(delta) > this.maxDiscontinuity) {
          this.maxDiscontinuity = Math.abs(delta);
        }

        // Compute acceleration if we have previous velocity
        if (this.lastVelocity !== undefined) {
          const acceleration = (velocity - this.lastVelocity) / dt;
          const absAcceleration = Math.abs(acceleration);

          this.accelerationSum += acceleration;
          this.accelerationCount++;

          if (absAcceleration > this.maxAcceleration) {
            this.maxAcceleration = absAcceleration;
          }
        }

        this.lastVelocity = velocity;
      }
    }

    // Add to window
    this.samples.push(sample);

    // Prune old samples (keep the window)
    while (this.samples.length > this.windowSize) {
      this.samples.shift();
    }
  }

  /**
   * Get the current smoothness metrics.
   */
  getMetrics(): SmoothnessMetrics {
    const averageVelocity =
      this.velocityCount > 0 ? this.velocitySum / this.velocityCount : 0;

    const averageAcceleration =
      this.accelerationCount > 0
        ? this.accelerationSum / this.accelerationCount
        : 0;

    // Compute jitter (standard deviation of velocity)
    let jitterScore = 0;
    if (this.velocityCount > 0) {
      const meanVelocity = this.velocitySum / this.velocityCount;
      const variance =
        this.velocitySquaredSum / this.velocityCount -
        meanVelocity * meanVelocity;
      jitterScore = Math.sqrt(Math.max(0, variance));
    }

    return {
      sampleCount: this.samples.length,
      averageVelocity,
      maxVelocity: this.maxVelocity,
      averageAcceleration,
      maxAcceleration: this.maxAcceleration,
      jitterScore,
      discontinuityCount: this.discontinuityCount,
      maxDiscontinuity: this.maxDiscontinuity,
      totalDistance: this.totalDistance,
    };
  }

  /**
   * Get the current velocity (change per ms) if available.
   */
  getCurrentVelocity(): number | undefined {
    return this.lastVelocity;
  }

  /**
   * Get all samples in the current window.
   */
  getSamples(): readonly Sample[] {
    return this.samples;
  }

  /**
   * Reset all recorded data.
   */
  clear(): void {
    this.samples.length = 0;
    this.velocitySum = 0;
    this.velocitySquaredSum = 0;
    this.accelerationSum = 0;
    this.maxVelocity = 0;
    this.maxAcceleration = 0;
    this.maxDiscontinuity = 0;
    this.discontinuityCount = 0;
    this.totalDistance = 0;
    this.velocityCount = 0;
    this.accelerationCount = 0;
    this.lastVelocity = undefined;
  }
}

// =============================================================================
// Multi-Field Smoothness Tracker
// =============================================================================

/**
 * Tracks smoothness across multiple named fields simultaneously.
 *
 * @example
 * ```ts
 * const tracker = new MultiFieldSmoothnessTracker(["x", "y", "rotation"]);
 *
 * // Each frame:
 * tracker.record(timestamp, {
 *   x: player.x,
 *   y: player.y,
 *   rotation: player.rotation,
 * });
 *
 * // Get metrics for specific field:
 * const xMetrics = tracker.getMetrics("x");
 *
 * // Get aggregate metrics:
 * const allMetrics = tracker.getAllMetrics();
 * ```
 */
export class MultiFieldSmoothnessTracker {
  private readonly recorders: Map<string, SmoothnessRecorder> = new Map();
  private readonly options: SmoothnessRecorderOptions;

  constructor(fields: string[], options: SmoothnessRecorderOptions = {}) {
    this.options = options;
    for (const field of fields) {
      this.recorders.set(field, new SmoothnessRecorder(options));
    }
  }

  /**
   * Record values for all tracked fields.
   *
   * @param timestamp - Time in milliseconds
   * @param values - Object with field values
   */
  record(timestamp: number, values: Record<string, number>): void {
    for (const [field, recorder] of this.recorders) {
      if (field in values) {
        recorder.record(timestamp, values[field]);
      }
    }
  }

  /**
   * Get metrics for a specific field.
   */
  getMetrics(field: string): SmoothnessMetrics | undefined {
    return this.recorders.get(field)?.getMetrics();
  }

  /**
   * Get metrics for all fields.
   */
  getAllMetrics(): Map<string, SmoothnessMetrics> {
    const result = new Map<string, SmoothnessMetrics>();
    for (const [field, recorder] of this.recorders) {
      result.set(field, recorder.getMetrics());
    }
    return result;
  }

  /**
   * Get aggregate jitter score across all fields.
   * Uses RMS (root mean square) to combine individual jitter scores.
   */
  getAggregateJitter(): number {
    let sumSquared = 0;
    let count = 0;

    for (const recorder of this.recorders.values()) {
      const metrics = recorder.getMetrics();
      sumSquared += metrics.jitterScore * metrics.jitterScore;
      count++;
    }

    return count > 0 ? Math.sqrt(sumSquared / count) : 0;
  }

  /**
   * Get total discontinuity count across all fields.
   */
  getTotalDiscontinuities(): number {
    let total = 0;
    for (const recorder of this.recorders.values()) {
      total += recorder.getMetrics().discontinuityCount;
    }
    return total;
  }

  /**
   * Add a new field to track.
   */
  addField(field: string): void {
    if (!this.recorders.has(field)) {
      this.recorders.set(field, new SmoothnessRecorder(this.options));
    }
  }

  /**
   * Clear all recorded data.
   */
  clear(): void {
    for (const recorder of this.recorders.values()) {
      recorder.clear();
    }
  }
}
