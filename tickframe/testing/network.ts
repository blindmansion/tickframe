import type { Clock } from "../clock";

// =============================================================================
// Network Conditions
// =============================================================================

/**
 * Configuration for simulating network conditions.
 * All times are in milliseconds.
 */
export interface NetworkConditions {
  /**
   * Base one-way latency in milliseconds.
   * This is the minimum time for a message to travel.
   */
  latency: number;

  /**
   * Random variation added to latency (±jitter ms).
   * Actual latency will be: latency + random(-jitter, +jitter)
   */
  jitter: number;

  /**
   * Probability of packet loss (0-1).
   * 0 = no loss, 0.1 = 10% loss, 1 = all packets dropped.
   */
  packetLoss: number;

  /**
   * Probability of packet duplication (0-1).
   * Duplicated packets arrive with slightly different timing.
   */
  packetDuplication: number;

  /**
   * Whether packets can arrive out of order.
   * If true, packets may be reordered based on jitter.
   * If false, packets are delivered in send order (within delivery window).
   */
  allowReordering: boolean;
}

// =============================================================================
// Condition Presets
// =============================================================================

/**
 * Instant delivery - no network simulation.
 * Use this for tests that don't need network delay.
 */
export const INSTANT: NetworkConditions = {
  latency: 0,
  jitter: 0,
  packetLoss: 0,
  packetDuplication: 0,
  allowReordering: false,
};

/**
 * Local network (LAN) - very low latency.
 */
export const LAN: NetworkConditions = {
  latency: 2,
  jitter: 1,
  packetLoss: 0,
  packetDuplication: 0,
  allowReordering: false,
};

/**
 * Typical WiFi connection.
 */
export const WIFI: NetworkConditions = {
  latency: 30,
  jitter: 10,
  packetLoss: 0.005,
  packetDuplication: 0,
  allowReordering: true,
};

/**
 * Mobile network (4G/LTE).
 */
export const MOBILE: NetworkConditions = {
  latency: 80,
  jitter: 30,
  packetLoss: 0.01,
  packetDuplication: 0.001,
  allowReordering: true,
};

/**
 * Poor mobile connection (3G or bad signal).
 */
export const BAD_MOBILE: NetworkConditions = {
  latency: 200,
  jitter: 100,
  packetLoss: 0.05,
  packetDuplication: 0.01,
  allowReordering: true,
};

// =============================================================================
// Seeded Random Number Generator
// =============================================================================

/**
 * A simple seeded pseudo-random number generator.
 * Uses a linear congruential generator for reproducible sequences.
 *
 * @example
 * ```ts
 * const rng = new SeededRandom(12345);
 * console.log(rng.next()); // Always the same for seed 12345
 * ```
 */
export class SeededRandom {
  private state: number;

  /**
   * Create a new seeded RNG.
   * @param seed - The seed value (default: 12345)
   */
  constructor(seed = 12345) {
    this.state = seed;
  }

  /**
   * Get the next random number in [0, 1).
   */
  next(): number {
    // LCG parameters (same as glibc)
    this.state = (this.state * 1103515245 + 12345) & 0x7fffffff;
    return this.state / 0x80000000;
  }

  /**
   * Get a random number in the range [min, max).
   */
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  /**
   * Get a random integer in the range [min, max] (inclusive).
   */
  int(min: number, max: number): number {
    return Math.floor(this.range(min, max + 1));
  }

  /**
   * Return true with the given probability.
   * @param probability - Value from 0 to 1
   */
  chance(probability: number): boolean {
    return this.next() < probability;
  }

  /**
   * Reset the RNG to a new seed.
   */
  reset(seed: number): void {
    this.state = seed;
  }
}

// =============================================================================
// Message Queue
// =============================================================================

/**
 * A queued message waiting for delivery.
 */
export interface QueuedMessage {
  /** The message data */
  data: Uint8Array;

  /** Clock time when this message should be delivered */
  deliverAt: number;

  /** The destination (player ID for server→client, or undefined for client→server) */
  destination?: string;

  /** Sequence number for ordering (when reordering is disabled) */
  sequence: number;
}

/**
 * A queue of messages waiting for delivery.
 * Messages are delivered when the clock reaches their deliverAt time.
 */
export class MessageQueue {
  private readonly queue: QueuedMessage[] = [];
  private sequenceCounter = 0;

  /**
   * Add a message to the queue.
   */
  enqueue(message: Omit<QueuedMessage, "sequence">): void {
    this.queue.push({
      ...message,
      sequence: this.sequenceCounter++,
    });
  }

  /**
   * Get all messages ready for delivery at the given time.
   * Removes them from the queue.
   *
   * @param now - The current clock time
   * @param preserveOrder - If true, sort by sequence; if false, may reorder
   */
  dequeue(now: number, preserveOrder: boolean): QueuedMessage[] {
    const ready: QueuedMessage[] = [];
    const remaining: QueuedMessage[] = [];

    for (const msg of this.queue) {
      if (msg.deliverAt <= now) {
        ready.push(msg);
      } else {
        remaining.push(msg);
      }
    }

    this.queue.length = 0;
    this.queue.push(...remaining);

    if (preserveOrder) {
      ready.sort((a, b) => a.sequence - b.sequence);
    }
    // If not preserving order, return in whatever order they were ready
    // (effectively random based on jitter)

    return ready;
  }

  /**
   * Get the number of pending messages.
   */
  get size(): number {
    return this.queue.length;
  }

  /**
   * Get the next delivery time, or undefined if empty.
   */
  nextDeliveryTime(): number | undefined {
    if (this.queue.length === 0) return undefined;
    return Math.min(...this.queue.map((m) => m.deliverAt));
  }

  /**
   * Clear all pending messages.
   */
  clear(): void {
    this.queue.length = 0;
  }
}

// =============================================================================
// Network Simulator
// =============================================================================

/**
 * Simulates network conditions for message delivery.
 *
 * Messages are queued with simulated latency and optionally dropped,
 * duplicated, or reordered based on the configured conditions.
 *
 * @example
 * ```ts
 * const clock = new ManualClock();
 * const simulator = new NetworkSimulator(clock, WIFI);
 *
 * // Send a message
 * simulator.send(data, "player1");
 *
 * // Advance time past the latency
 * clock.advance(50);
 *
 * // Get delivered messages
 * const messages = simulator.flush();
 * ```
 */
export class NetworkSimulator {
  private readonly clock: Clock;
  private readonly rng: SeededRandom;
  private readonly queue: MessageQueue;
  private _conditions: NetworkConditions;

  // Statistics
  private _messagesSent = 0;
  private _messagesDropped = 0;
  private _messagesDelivered = 0;
  private _messagesDuplicated = 0;

  constructor(clock: Clock, conditions: NetworkConditions, seed = 12345) {
    this.clock = clock;
    this._conditions = conditions;
    this.rng = new SeededRandom(seed);
    this.queue = new MessageQueue();
  }

  /**
   * Get the current network conditions.
   */
  get conditions(): NetworkConditions {
    return this._conditions;
  }

  /**
   * Update the network conditions.
   * Takes effect for newly sent messages.
   */
  setConditions(conditions: NetworkConditions): void {
    this._conditions = conditions;
  }

  /**
   * Queue a message for delivery with simulated network conditions.
   *
   * @param data - The message data
   * @param destination - Optional destination identifier
   */
  send(data: Uint8Array, destination?: string): void {
    this._messagesSent++;

    // Check for packet loss
    if (this.rng.chance(this._conditions.packetLoss)) {
      this._messagesDropped++;
      return;
    }

    // Calculate delivery time with jitter
    const jitterOffset = this.rng.range(
      -this._conditions.jitter,
      this._conditions.jitter
    );
    const delay = Math.max(0, this._conditions.latency + jitterOffset);
    const deliverAt = this.clock.now() + delay;

    this.queue.enqueue({ data, deliverAt, destination });

    // Check for packet duplication
    if (this.rng.chance(this._conditions.packetDuplication)) {
      this._messagesDuplicated++;
      // Duplicate arrives with additional random delay
      const dupDelay = delay + this.rng.range(1, 20);
      this.queue.enqueue({
        data,
        deliverAt: this.clock.now() + dupDelay,
        destination,
      });
    }
  }

  /**
   * Get all messages ready for delivery and remove them from the queue.
   */
  flush(): QueuedMessage[] {
    const messages = this.queue.dequeue(
      this.clock.now(),
      !this._conditions.allowReordering
    );
    this._messagesDelivered += messages.length;
    return messages;
  }

  /**
   * Check if there are pending messages.
   */
  hasPending(): boolean {
    return this.queue.size > 0;
  }

  /**
   * Get the number of pending messages.
   */
  get pendingCount(): number {
    return this.queue.size;
  }

  /**
   * Get the next delivery time, or undefined if no pending messages.
   */
  nextDeliveryTime(): number | undefined {
    return this.queue.nextDeliveryTime();
  }

  /**
   * Clear all pending messages.
   */
  clear(): void {
    this.queue.clear();
  }

  /**
   * Get statistics about message handling.
   */
  getStats(): {
    messagesSent: number;
    messagesDropped: number;
    messagesDelivered: number;
    messagesDuplicated: number;
    dropRate: number;
  } {
    return {
      messagesSent: this._messagesSent,
      messagesDropped: this._messagesDropped,
      messagesDelivered: this._messagesDelivered,
      messagesDuplicated: this._messagesDuplicated,
      dropRate:
        this._messagesSent > 0 ? this._messagesDropped / this._messagesSent : 0,
    };
  }

  /**
   * Reset statistics.
   */
  resetStats(): void {
    this._messagesSent = 0;
    this._messagesDropped = 0;
    this._messagesDelivered = 0;
    this._messagesDuplicated = 0;
  }
}
