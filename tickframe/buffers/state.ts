import type { FieldType } from "../schema";

// =============================================================================
// StateBuffer
// =============================================================================

/**
 * Default capacity for buffers (in ticks).
 * At 60hz, 128 ticks ≈ 2 seconds of history.
 */
const DEFAULT_CAPACITY = 128;

/**
 * A tick-indexed buffer for storing game state snapshots.
 * Uses a ring buffer internally for O(1) access and fixed memory.
 * States are deep-cloned on save/load to prevent mutation issues.
 */
export class StateBuffer<T> {
  private readonly schema: FieldType<T>;
  private readonly buffer: Array<{ tick: number; state: T } | undefined>;
  private readonly capacity: number;

  private _oldestTick: number | undefined;
  private _newestTick: number | undefined;
  private _size = 0;

  constructor(schema: FieldType<T>, capacity: number = DEFAULT_CAPACITY) {
    this.schema = schema;
    this.capacity = capacity;
    this.buffer = new Array(capacity);
  }

  /**
   * Save a state snapshot at the given tick.
   * The state is deep-cloned to prevent external mutation.
   * If the buffer is full, the oldest entry is overwritten.
   */
  save(tick: number, state: T): void {
    // Validate the state
    this.schema.assertValid(state);

    const index = this.tickToIndex(tick);
    const existing = this.buffer[index];

    // If we're overwriting a different tick, we might be pruning
    if (existing !== undefined && existing.tick !== tick) {
      // Only decrement size if we're actually losing an entry
      if (this.isTickInRange(existing.tick)) {
        this._size--;
      }
    }

    // Deep clone the state
    const clonedState = structuredClone(state);

    // Store the entry
    this.buffer[index] = { tick, state: clonedState };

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
   * Load a state snapshot at the given tick.
   * Returns a deep clone to prevent external mutation.
   * Returns undefined if no state exists at that tick.
   */
  load(tick: number): T | undefined {
    const entry = this.getEntry(tick);
    if (entry === undefined) {
      return undefined;
    }
    // Return a deep clone
    return structuredClone(entry.state);
  }

  /**
   * Check if a state exists at the given tick.
   */
  has(tick: number): boolean {
    return this.getEntry(tick) !== undefined;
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
   * The number of states currently stored.
   */
  get size(): number {
    return this._size;
  }

  /**
   * Clear all stored states.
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
   * Get the entry at a tick, or undefined if not present.
   */
  private getEntry(tick: number): { tick: number; state: T } | undefined {
    const index = this.tickToIndex(tick);
    const entry = this.buffer[index];
    if (entry !== undefined && entry.tick === tick) {
      return entry;
    }
    return undefined;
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

    // Calculate how many ticks we're spanning
    const span = this._newestTick - this._oldestTick + 1;

    if (span > this.capacity) {
      // Need to prune - update oldest to what we can actually store
      const newOldest = this._newestTick - this.capacity + 1;

      // Count how many entries we're losing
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
