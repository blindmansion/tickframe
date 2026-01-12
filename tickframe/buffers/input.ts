// =============================================================================
// InputBuffer
// =============================================================================

/**
 * Default capacity for buffers (in ticks).
 * At 60hz, 128 ticks ≈ 2 seconds of history.
 */
const DEFAULT_CAPACITY = 128;

/**
 * A stored input entry with tick, timestamp, and the input data.
 */
export interface InputEntry<I> {
  /** The simulation tick this input is for */
  tick: number;
  /** The timestamp when this input was generated (client time) */
  timestamp: number;
  /** The input data */
  input: I;
}

/**
 * A tick-indexed buffer for storing player inputs.
 * Uses a ring buffer internally for O(1) access and fixed memory.
 * Inputs are NOT cloned - they should be treated as immutable.
 */
export class InputBuffer<I> {
  private readonly buffer: Array<InputEntry<I> | undefined>;
  private readonly capacity: number;

  private _oldestTick: number | undefined;
  private _newestTick: number | undefined;
  private _size = 0;

  constructor(capacity: number = DEFAULT_CAPACITY) {
    this.capacity = capacity;
    this.buffer = new Array(capacity);
  }

  /**
   * Store an input at the given tick.
   * Inputs are NOT cloned - treat them as immutable after storing.
   * If the buffer is full, the oldest entry is overwritten.
   *
   * @param tick - The simulation tick this input is for
   * @param input - The input data
   * @param timestamp - The timestamp when this input was generated (client time)
   */
  set(tick: number, input: I, timestamp: number): void {
    const index = this.tickToIndex(tick);
    const existing = this.buffer[index];

    // If we're overwriting a different tick, we might be pruning
    if (existing !== undefined && existing.tick !== tick) {
      if (this.isTickInRange(existing.tick)) {
        this._size--;
      }
    }

    // Store the entry (no cloning)
    this.buffer[index] = { tick, timestamp, input };

    // Update bounds
    if (this._oldestTick === undefined || tick < this._oldestTick) {
      this._oldestTick = tick;
    }
    if (this._newestTick === undefined || tick > this._newestTick) {
      this._newestTick = tick;
    }

    // Update size if this is a new entry
    if (existing === undefined || existing.tick !== tick) {
      this._size++;
    }

    // Prune if we've exceeded capacity
    this.pruneIfNeeded();
  }

  /**
   * Get the input at the given tick.
   * Returns undefined if no input exists at that tick.
   */
  get(tick: number): I | undefined {
    const entry = this.getEntry(tick);
    return entry?.input;
  }

  /**
   * Check if an input exists at the given tick.
   */
  has(tick: number): boolean {
    return this.getEntry(tick) !== undefined;
  }

  /**
   * Get the full entry at the given tick, including timestamp.
   * Returns undefined if no input exists at that tick.
   */
  getEntry(tick: number): InputEntry<I> | undefined {
    const index = this.tickToIndex(tick);
    const entry = this.buffer[index];
    if (entry !== undefined && entry.tick === tick) {
      return entry;
    }
    return undefined;
  }

  /**
   * Get all inputs in the range [fromTick, toTick] inclusive.
   * Returns entries sorted by tick ascending.
   * Useful for resimulation after rollback.
   */
  getRange(fromTick: number, toTick: number): Array<InputEntry<I>> {
    const result: Array<InputEntry<I>> = [];

    for (let tick = fromTick; tick <= toTick; tick++) {
      const entry = this.getEntry(tick);
      if (entry !== undefined) {
        result.push(entry);
      }
    }

    return result;
  }

  /**
   * The oldest tick in the buffer, or undefined if empty.
   */
  get oldestTick(): number | undefined {
    return this._oldestTick;
  }

  /**
   * The newest tick in the buffer, or undefined if empty.
   */
  get newestTick(): number | undefined {
    return this._newestTick;
  }

  /**
   * The number of inputs currently stored.
   */
  get size(): number {
    return this._size;
  }

  /**
   * Clear all stored inputs.
   */
  clear(): void {
    for (let i = 0; i < this.capacity; i++) {
      this.buffer[i] = undefined;
    }
    this._oldestTick = undefined;
    this._newestTick = undefined;
    this._size = 0;
  }

  /**
   * Convert a tick to a buffer index.
   */
  private tickToIndex(tick: number): number {
    // Handle negative ticks correctly
    return ((tick % this.capacity) + this.capacity) % this.capacity;
  }

  /**
   * Check if a tick is within the current valid range.
   */
  private isTickInRange(tick: number): boolean {
    if (this._oldestTick === undefined || this._newestTick === undefined) {
      return false;
    }
    return tick >= this._oldestTick && tick <= this._newestTick;
  }

  /**
   * Prune old entries if we've exceeded capacity.
   */
  private pruneIfNeeded(): void {
    if (this._oldestTick === undefined || this._newestTick === undefined) {
      return;
    }

    const span = this._newestTick - this._oldestTick + 1;

    if (span > this.capacity) {
      const newOldest = this._newestTick - this.capacity + 1;

      let lost = 0;
      for (let t = this._oldestTick; t < newOldest; t++) {
        if (this.getEntry(t) !== undefined) {
          lost++;
        }
      }
      this._size -= lost;
      this._oldestTick = newOldest;
    }
  }
}
