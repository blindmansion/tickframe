/**
 * Snapshot buffer for entity interpolation.
 *
 * Stores recent server state snapshots to enable smooth interpolation
 * of non-owned (remote) entities. Remote entities render slightly in
 * the past, interpolating between known server positions.
 */

// =============================================================================
// Types
// =============================================================================

/**
 * A snapshot of game state at a specific point in time.
 */
export interface Snapshot<S> {
  /** The game state */
  state: S;
  /** The server tick number */
  tick: number;
  /** The server timestamp (from message header) */
  serverTimestamp: number;
  /** Local timestamp when this snapshot was received */
  receivedAt: number;
}

/**
 * Result of finding two snapshots to interpolate between.
 */
export interface SnapshotBracket<S> {
  /** The earlier snapshot */
  from: Snapshot<S>;
  /** The later snapshot */
  to: Snapshot<S>;
  /** Interpolation factor (0 = from, 1 = to) */
  alpha: number;
}

// =============================================================================
// Snapshot Buffer
// =============================================================================

/**
 * Buffer that stores recent server state snapshots for interpolation.
 *
 * Non-owned entities are rendered with a small delay (interpolation delay)
 * to ensure we always have two snapshots to interpolate between. This
 * absorbs network jitter and provides smooth motion.
 */
export class SnapshotBuffer<S> {
  private snapshots: Snapshot<S>[] = [];
  private readonly maxSize: number;

  /**
   * Create a new snapshot buffer.
   * @param maxSize - Maximum number of snapshots to keep (default: 5)
   */
  constructor(maxSize = 5) {
    this.maxSize = maxSize;
  }

  /**
   * Add a new snapshot to the buffer.
   * Snapshots are kept sorted by tick number, oldest first.
   */
  add(
    state: S,
    tick: number,
    serverTimestamp: number,
    receivedAt: number
  ): void {
    const snapshot: Snapshot<S> = {
      state: structuredClone(state),
      tick,
      serverTimestamp,
      receivedAt,
    };

    // Insert in sorted order by tick
    let inserted = false;
    for (let i = 0; i < this.snapshots.length; i++) {
      if (tick < this.snapshots[i].tick) {
        this.snapshots.splice(i, 0, snapshot);
        inserted = true;
        break;
      } else if (tick === this.snapshots[i].tick) {
        // Replace existing snapshot for same tick
        this.snapshots[i] = snapshot;
        inserted = true;
        break;
      }
    }

    if (!inserted) {
      this.snapshots.push(snapshot);
    }

    // Trim old snapshots
    while (this.snapshots.length > this.maxSize) {
      this.snapshots.shift();
    }
  }

  /**
   * Find two snapshots that bracket the given render time.
   * Returns null if we don't have enough snapshots or the time is out of range.
   *
   * @param renderTime - The time to find snapshots for (typically: now - interpolationDelay)
   * @returns The two snapshots and interpolation alpha, or null if unavailable
   */
  getBracket(renderTime: number): SnapshotBracket<S> | null {
    if (this.snapshots.length < 2) {
      return null;
    }

    // Find the two snapshots that bracket renderTime
    // We use receivedAt for timing since that's in local clock terms
    for (let i = 0; i < this.snapshots.length - 1; i++) {
      const from = this.snapshots[i];
      const to = this.snapshots[i + 1];

      if (renderTime >= from.receivedAt && renderTime <= to.receivedAt) {
        const duration = to.receivedAt - from.receivedAt;
        const alpha = duration > 0 ? (renderTime - from.receivedAt) / duration : 1;
        return { from, to, alpha: Math.max(0, Math.min(1, alpha)) };
      }
    }

    // If renderTime is past all snapshots, use the last two and clamp alpha to 1
    // This provides a stable position when no new snapshots arrive
    if (renderTime > this.snapshots[this.snapshots.length - 1].receivedAt) {
      const from = this.snapshots[this.snapshots.length - 2];
      const to = this.snapshots[this.snapshots.length - 1];
      return { from, to, alpha: 1 };
    }

    // If renderTime is before all snapshots, use the first two and clamp alpha to 0
    if (renderTime < this.snapshots[0].receivedAt) {
      const from = this.snapshots[0];
      const to = this.snapshots[1];
      return { from, to, alpha: 0 };
    }

    return null;
  }

  /**
   * Get the latest snapshot, if any.
   */
  getLatest(): Snapshot<S> | undefined {
    return this.snapshots.length > 0
      ? this.snapshots[this.snapshots.length - 1]
      : undefined;
  }

  /**
   * Get the number of snapshots in the buffer.
   */
  get length(): number {
    return this.snapshots.length;
  }

  /**
   * Clear all snapshots from the buffer.
   */
  clear(): void {
    this.snapshots = [];
  }
}
