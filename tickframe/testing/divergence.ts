/**
 * Divergence Recorder - Measures prediction accuracy by comparing predicted vs authoritative state.
 *
 * Use this to validate that client-side prediction stays within acceptable bounds
 * and that corrections are minimally disruptive.
 *
 * @example
 * ```ts
 * const recorder = new DivergenceRecorder(gameSchema);
 *
 * // When server correction arrives:
 * recorder.record(tick, predictedState, authoritativeState);
 *
 * // After test:
 * const metrics = recorder.getMetrics();
 * expect(metrics.maxDivergence).toBeLessThan(10);
 * expect(metrics.correctionCount).toBeLessThan(5);
 * ```
 */

import type { FieldType } from "../schema";

// =============================================================================
// Types
// =============================================================================

export interface DivergenceMetrics {
  /** Number of comparisons recorded */
  sampleCount: number;

  /** Current divergence (from most recent sample) */
  currentDivergence: number;

  /** Maximum divergence observed */
  maxDivergence: number;

  /** Average divergence across all samples */
  averageDivergence: number;

  /** Number of samples where divergence exceeded zero */
  correctionCount: number;

  /** Sum of all divergences (total "wrongness") */
  totalDivergence: number;

  /** Tick with the maximum divergence */
  worstTick: number | undefined;

  /** Per-field breakdown of max divergence */
  perFieldMax: Map<string, number>;
}

export interface DivergenceRecorderOptions {
  /**
   * Number of samples to keep in history.
   * Default: 128
   */
  historySize?: number;

  /**
   * Minimum divergence to count as a "correction".
   * Default: 0 (any difference counts)
   */
  correctionThreshold?: number;
}

interface DivergenceSample {
  tick: number;
  divergence: number;
  perField: Map<string, number>;
}

// =============================================================================
// Divergence Computation
// =============================================================================

/**
 * Compute the divergence between two values using the schema structure.
 * Returns a positive number representing "how different" the values are.
 *
 * - Numbers: absolute difference
 * - Booleans: 0 if same, 1 if different
 * - Strings: 0 if same, 1 if different
 * - Arrays: sum of element divergences (0 for length mismatch elements)
 * - Objects: sum of field divergences
 * - Maps: sum of value divergences for matching keys
 */
export function computeDivergence<T>(
  schema: FieldType<T>,
  predicted: T,
  authoritative: T
): number {
  return computeValueDivergence(schema, predicted, authoritative);
}

/**
 * Compute per-field divergence for an object schema.
 * Returns a map of field names to their individual divergence values.
 */
export function computePerFieldDivergence<T>(
  schema: FieldType<T>,
  predicted: T,
  authoritative: T
): Map<string, number> {
  const result = new Map<string, number>();

  if (schema._kind !== "object") {
    // Not an object, return single entry
    result.set(
      "value",
      computeValueDivergence(schema, predicted, authoritative)
    );
    return result;
  }

  const fields = (schema as { _fields?: Record<string, FieldType<unknown>> })
    ._fields;
  if (!fields) {
    return result;
  }

  const predObj = predicted as Record<string, unknown>;
  const authObj = authoritative as Record<string, unknown>;

  for (const key of Object.keys(fields)) {
    const divergence = computeValueDivergence(
      fields[key],
      predObj[key],
      authObj[key]
    );
    result.set(key, divergence);
  }

  return result;
}

function computeValueDivergence(
  field: FieldType<unknown>,
  a: unknown,
  b: unknown
): number {
  // Handle identical references
  if (a === b) {
    return 0;
  }

  // Handle null/undefined
  if (a == null || b == null) {
    return a == null && b == null ? 0 : 1;
  }

  switch (field._kind) {
    case "number": {
      const numA = a as number;
      const numB = b as number;
      // Handle NaN
      if (Number.isNaN(numA) && Number.isNaN(numB)) {
        return 0;
      }
      if (Number.isNaN(numA) || Number.isNaN(numB)) {
        return Infinity;
      }
      return Math.abs(numA - numB);
    }

    case "boolean":
    case "string": {
      return a === b ? 0 : 1;
    }

    case "array": {
      const arrA = a as unknown[];
      const arrB = b as unknown[];
      const itemField = (field as { _item?: FieldType<unknown> })._item;

      if (!itemField) {
        return arrA === arrB ? 0 : 1;
      }

      let divergence = 0;
      const maxLen = Math.max(arrA.length, arrB.length);

      for (let i = 0; i < maxLen; i++) {
        if (i >= arrA.length || i >= arrB.length) {
          // Missing element - count as divergence
          divergence += 1;
        } else {
          divergence += computeValueDivergence(itemField, arrA[i], arrB[i]);
        }
      }

      return divergence;
    }

    case "map": {
      const mapA = a as Map<string, unknown>;
      const mapB = b as Map<string, unknown>;
      const valueField = (field as { _value?: FieldType<unknown> })._value;

      if (!valueField) {
        return mapA === mapB ? 0 : 1;
      }

      let divergence = 0;
      const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);

      for (const key of allKeys) {
        const valA = mapA.get(key);
        const valB = mapB.get(key);

        if (valA === undefined || valB === undefined) {
          // Key missing in one - count as divergence
          divergence += 1;
        } else {
          divergence += computeValueDivergence(valueField, valA, valB);
        }
      }

      return divergence;
    }

    case "object": {
      const objA = a as Record<string, unknown>;
      const objB = b as Record<string, unknown>;
      const fields = (field as { _fields?: Record<string, FieldType<unknown>> })
        ._fields;

      if (!fields) {
        return objA === objB ? 0 : 1;
      }

      let divergence = 0;
      for (const key of Object.keys(fields)) {
        divergence += computeValueDivergence(fields[key], objA[key], objB[key]);
      }

      return divergence;
    }

    default:
      return a === b ? 0 : 1;
  }
}

// =============================================================================
// DivergenceRecorder
// =============================================================================

/**
 * Records predicted vs authoritative state comparisons and computes metrics.
 *
 * Use this to measure prediction accuracy and correction frequency.
 */
export class DivergenceRecorder<T> {
  private readonly schema: FieldType<T>;
  private readonly historySize: number;
  private readonly correctionThreshold: number;
  private readonly history: DivergenceSample[] = [];

  // Running statistics
  private totalDivergence = 0;
  private maxDivergence = 0;
  private correctionCount = 0;
  private sampleCount = 0;
  private worstTick: number | undefined;
  private currentDivergence = 0;
  private perFieldMax: Map<string, number> = new Map();

  constructor(schema: FieldType<T>, options: DivergenceRecorderOptions = {}) {
    this.schema = schema;
    this.historySize = options.historySize ?? 128;
    this.correctionThreshold = options.correctionThreshold ?? 0;
  }

  /**
   * Record a comparison between predicted and authoritative state.
   *
   * @param tick - The tick number for this comparison
   * @param predicted - The client's predicted state
   * @param authoritative - The server's authoritative state
   */
  record(tick: number, predicted: T, authoritative: T): void {
    const divergence = computeDivergence(this.schema, predicted, authoritative);
    const perField = computePerFieldDivergence(
      this.schema,
      predicted,
      authoritative
    );

    this.currentDivergence = divergence;
    this.totalDivergence += divergence;
    this.sampleCount++;

    if (divergence > this.maxDivergence) {
      this.maxDivergence = divergence;
      this.worstTick = tick;
    }

    if (divergence > this.correctionThreshold) {
      this.correctionCount++;
    }

    // Track per-field maximums
    for (const [field, fieldDivergence] of perField) {
      const current = this.perFieldMax.get(field) ?? 0;
      if (fieldDivergence > current) {
        this.perFieldMax.set(field, fieldDivergence);
      }
    }

    // Add to history
    this.history.push({ tick, divergence, perField });

    // Prune old history
    while (this.history.length > this.historySize) {
      this.history.shift();
    }
  }

  /**
   * Get the current divergence metrics.
   */
  getMetrics(): DivergenceMetrics {
    return {
      sampleCount: this.sampleCount,
      currentDivergence: this.currentDivergence,
      maxDivergence: this.maxDivergence,
      averageDivergence:
        this.sampleCount > 0 ? this.totalDivergence / this.sampleCount : 0,
      correctionCount: this.correctionCount,
      totalDivergence: this.totalDivergence,
      worstTick: this.worstTick,
      perFieldMax: new Map(this.perFieldMax),
    };
  }

  /**
   * Get divergence at a specific tick from history.
   * Returns undefined if tick is not in history.
   */
  getDivergenceAtTick(tick: number): number | undefined {
    const sample = this.history.find((s) => s.tick === tick);
    return sample?.divergence;
  }

  /**
   * Get per-field divergence at a specific tick from history.
   */
  getPerFieldDivergenceAtTick(tick: number): Map<string, number> | undefined {
    const sample = this.history.find((s) => s.tick === tick);
    return sample?.perField;
  }

  /**
   * Get the history of divergence samples.
   */
  getHistory(): readonly DivergenceSample[] {
    return this.history;
  }

  /**
   * Check if prediction is within acceptable bounds.
   *
   * @param maxAllowed - Maximum acceptable divergence
   * @returns true if all recorded divergences are within bounds
   */
  isWithinBounds(maxAllowed: number): boolean {
    return this.maxDivergence <= maxAllowed;
  }

  /**
   * Reset all recorded data.
   */
  clear(): void {
    this.history.length = 0;
    this.totalDivergence = 0;
    this.maxDivergence = 0;
    this.correctionCount = 0;
    this.sampleCount = 0;
    this.worstTick = undefined;
    this.currentDivergence = 0;
    this.perFieldMax.clear();
  }
}

// =============================================================================
// Divergence Threshold Helpers
// =============================================================================

/**
 * Common divergence thresholds for different game types.
 * Use these as starting points for your tests.
 */
export const DivergenceThresholds = {
  /** Tight tolerance for precise games (fighting games, platformers) */
  TIGHT: 0.1,

  /** Normal tolerance for most action games */
  NORMAL: 1.0,

  /** Relaxed tolerance for slower-paced games */
  RELAXED: 5.0,

  /** Very relaxed tolerance for games with high latency tolerance */
  LOOSE: 10.0,
} as const;

/**
 * Helper to assert divergence is within bounds.
 * Throws with detailed information if bounds are exceeded.
 */
export function assertDivergenceWithinBounds<T>(
  recorder: DivergenceRecorder<T>,
  maxAllowed: number,
  message?: string
): void {
  const metrics = recorder.getMetrics();

  if (metrics.maxDivergence > maxAllowed) {
    const details = [
      `Max divergence: ${metrics.maxDivergence.toFixed(
        4
      )} (allowed: ${maxAllowed})`,
      `Worst tick: ${metrics.worstTick}`,
      `Total corrections: ${metrics.correctionCount}`,
      `Average divergence: ${metrics.averageDivergence.toFixed(4)}`,
    ];

    if (metrics.perFieldMax.size > 0) {
      details.push("Per-field max divergence:");
      for (const [field, max] of metrics.perFieldMax) {
        details.push(`  ${field}: ${max.toFixed(4)}`);
      }
    }

    const prefix = message ? `${message}\n` : "";
    throw new Error(
      `${prefix}Divergence exceeded bounds:\n${details.join("\n")}`
    );
  }
}
