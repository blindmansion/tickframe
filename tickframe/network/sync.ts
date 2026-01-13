import type { Clock } from "../clock";

// =============================================================================
// Tick Synchronizer
// =============================================================================

/**
 * Configuration options for TickSynchronizer.
 */
export interface TickSynchronizerOptions {
  /**
   * The clock to use for time measurements.
   */
  clock: Clock;

  /**
   * Milliseconds per tick (e.g., 50 for 20Hz tick rate).
   */
  msPerTick: number;

  /**
   * Initial RTT estimate in milliseconds.
   * Used before any ping/pong measurements are available.
   * @default 100
   */
  initialRTT?: number;

  /**
   * Initial jitter estimate in milliseconds.
   * @default 20
   */
  initialJitter?: number;

  /**
   * Number of extra ticks to add as a safety buffer.
   * Higher values reduce input drops but increase perceived latency.
   * @default 2
   */
  bufferTicks?: number;

  /**
   * Smoothing factor for RTT (0-1). Higher = more smoothing.
   * @default 0.9
   */
  rttSmoothing?: number;

  /**
   * Maximum ticks to run in a single frame to prevent spiral of death.
   * @default 5
   */
  maxTicksPerFrame?: number;
}

/**
 * Result from getTicksToRun().
 */
export interface TickRunResult {
  /**
   * Number of ticks to run this frame.
   */
  ticksToRun: number;

  /**
   * Current tick deficit (positive = behind, negative = ahead).
   */
  tickDelta: number;

  /**
   * The target tick the client should be at.
   */
  targetTick: number;
}

/**
 * TickSynchronizer helps keep the client tick synchronized with the server.
 *
 * It tracks RTT via ping/pong measurements and calculates how many ticks
 * the client should run to stay appropriately ahead of the server.
 *
 * The client needs to be ahead by approximately RTT/2 so that inputs
 * sent for tick N arrive at the server before it simulates tick N.
 *
 * @example
 * ```ts
 * const sync = new TickSynchronizer({ clock, msPerTick: 50 });
 *
 * // In your game loop:
 * const { ticksToRun } = sync.getTicksToRun(client.tick, client.lastServerTick);
 * for (let i = 0; i < ticksToRun; i++) {
 *   client.doTick();
 * }
 *
 * // Periodically send pings and handle pongs:
 * if (sync.shouldSendPing()) {
 *   client.sendPing(sync.createPingTimestamp());
 * }
 * sync.onPongReceived(lastPongTimestamp);
 * ```
 */
export class TickSynchronizer {
  private readonly clock: Clock;
  private readonly msPerTick: number;
  private readonly bufferTicks: number;
  private readonly rttSmoothing: number;
  private readonly maxTicksPerFrame: number;

  private _smoothedRTT: number;
  private _jitter: number;
  private _lastPingSentAt: number | undefined;
  private _lastPingTimestamp: number | undefined;
  private _sampleCount = 0;

  // Clock offset tracking: serverTime ≈ clientTime + clockOffset
  private _clockOffset: number | undefined;
  private _clockOffsetSampleCount = 0;

  constructor(options: TickSynchronizerOptions) {
    this.clock = options.clock;
    this.msPerTick = options.msPerTick;
    this.bufferTicks = options.bufferTicks ?? 2;
    this.rttSmoothing = options.rttSmoothing ?? 0.9;
    this.maxTicksPerFrame = options.maxTicksPerFrame ?? 5;

    this._smoothedRTT = options.initialRTT ?? 100;
    this._jitter = options.initialJitter ?? 20;
  }

  /**
   * The current smoothed RTT estimate in milliseconds.
   */
  get smoothedRTT(): number {
    return this._smoothedRTT;
  }

  /**
   * The current jitter estimate in milliseconds.
   */
  get jitter(): number {
    return this._jitter;
  }

  /**
   * Number of RTT samples that have been collected.
   */
  get sampleCount(): number {
    return this._sampleCount;
  }

  /**
   * The estimated offset between client and server clocks in milliseconds.
   * serverTime ≈ clientTime + clockOffset
   * Returns undefined if no clock offset samples have been collected.
   */
  get clockOffset(): number | undefined {
    return this._clockOffset;
  }

  /**
   * Number of clock offset samples that have been collected.
   */
  get clockOffsetSampleCount(): number {
    return this._clockOffsetSampleCount;
  }

  /**
   * Create a timestamp for a ping message.
   * Call this when sending a ping, and pass the result to client.sendPing().
   */
  createPingTimestamp(): number {
    const timestamp = this.clock.now();
    this._lastPingSentAt = timestamp;
    this._lastPingTimestamp = timestamp;
    return timestamp;
  }

  /**
   * Record the receipt of a pong message.
   * @param sentTimestamp - The timestamp that was echoed back in the pong
   */
  onPongReceived(sentTimestamp: number): void {
    const now = this.clock.now();
    const rtt = now - sentTimestamp;

    if (rtt < 0) {
      // Invalid measurement (clock went backwards?), ignore
      return;
    }

    this._sampleCount++;

    if (this._sampleCount === 1) {
      // First sample: use it directly
      this._smoothedRTT = rtt;
      this._jitter = rtt * 0.1; // Initial jitter estimate
    } else {
      // Exponential moving average
      const alpha = 1 - this.rttSmoothing;
      const deviation = Math.abs(rtt - this._smoothedRTT);
      this._smoothedRTT = this.rttSmoothing * this._smoothedRTT + alpha * rtt;
      this._jitter = this.rttSmoothing * this._jitter + alpha * deviation;
    }
  }

  /**
   * Calculate how many ticks ahead of the server the client should be.
   * This accounts for one-way latency (RTT/2), jitter, and safety buffer.
   */
  getTicksAhead(): number {
    const oneWayMs = this._smoothedRTT / 2;
    const safetyMs = this._jitter;
    const msAhead = oneWayMs + safetyMs;
    return Math.ceil(msAhead / this.msPerTick) + this.bufferTicks;
  }

  /**
   * Calculate the target tick the client should be at.
   * @param lastServerTick - The most recent tick received from the server
   */
  getTargetTick(lastServerTick: number): number {
    // `lastServerTick` is the tick value from the last STATE message we received,
    // which is inherently stale by roughly one-way latency (RTT/2).
    //
    // To stay *ahead* of the server (so inputs for tick N arrive before the
    // server simulates tick N), we need to account for:
    // - the staleness of the server tick we observe (~one-way)
    // - the desired lead over the server (~one-way + jitter + buffer)
    //
    // Approximation: server is ahead of lastServerTick by ~one-way latency.
    const oneWayMs = this._smoothedRTT / 2;
    const ticksInTransit = Math.ceil(oneWayMs / this.msPerTick);
    return lastServerTick + ticksInTransit + this.getTicksAhead();
  }

  /**
   * Calculate how many ticks to run this frame.
   *
   * @param currentTick - The client's current tick
   * @param lastServerTick - The most recent tick received from the server
   *                         (undefined if no server state received yet)
   * @returns Information about how many ticks to run
   */
  getTicksToRun(
    currentTick: number,
    lastServerTick: number | undefined
  ): TickRunResult {
    // If we haven't received any server state yet, just run 1 tick
    if (lastServerTick === undefined) {
      return {
        ticksToRun: 1,
        tickDelta: 0,
        targetTick: currentTick + 1,
      };
    }

    const targetTick = this.getTargetTick(lastServerTick);
    const tickDelta = targetTick - currentTick;

    let ticksToRun: number;

    if (tickDelta > 0) {
      // Behind: need to catch up (but cap to prevent spiral of death)
      ticksToRun = Math.min(tickDelta, this.maxTicksPerFrame);
    } else if (tickDelta < -1) {
      // Way ahead: skip this frame's tick
      ticksToRun = 0;
    } else {
      // On target or slightly ahead: run 1 tick
      ticksToRun = 1;
    }

    return {
      ticksToRun,
      tickDelta,
      targetTick,
    };
  }

  /**
   * Check if it's time to send a ping.
   * @param intervalMs - Minimum milliseconds between pings (default: 1000)
   */
  shouldSendPing(intervalMs = 1000): boolean {
    if (this._lastPingSentAt === undefined) {
      return true;
    }
    return this.clock.now() - this._lastPingSentAt >= intervalMs;
  }

  /**
   * Update the clock offset estimate from a server timestamp.
   *
   * Call this when receiving a STATE message that includes a server timestamp.
   * The offset is estimated as: serverTime - clientTime - RTT/2
   *
   * This uses the smoothed RTT to estimate one-way latency. The resulting
   * offset can be used to convert client timestamps to approximate server time.
   *
   * @param serverTimestamp - The server's clock time when state was broadcast
   */
  onServerTimestamp(serverTimestamp: number): void {
    const clientNow = this.clock.now();

    // Estimate one-way latency as RTT/2
    const oneWayLatency = this._smoothedRTT / 2;

    // Server sent at serverTimestamp, we received at clientNow
    // So: serverTimestamp + oneWayLatency ≈ clientNow (in server time domain)
    // Therefore: serverTime = clientTime + offset
    // offset = serverTimestamp - (clientNow - oneWayLatency)
    const estimatedOffset = serverTimestamp - clientNow + oneWayLatency;

    this._clockOffsetSampleCount++;

    if (this._clockOffset === undefined) {
      // First sample
      this._clockOffset = estimatedOffset;
    } else {
      // Exponential moving average
      const alpha = 1 - this.rttSmoothing;
      this._clockOffset = this.rttSmoothing * this._clockOffset + alpha * estimatedOffset;
    }
  }

  /**
   * Convert a client timestamp to approximate server time.
   * Returns undefined if no clock offset samples have been collected.
   *
   * @param clientTimestamp - A timestamp from the client's clock
   * @returns The approximate server time, or undefined if clock offset unknown
   */
  toServerTime(clientTimestamp: number): number | undefined {
    if (this._clockOffset === undefined) {
      return undefined;
    }
    return clientTimestamp + this._clockOffset;
  }

  /**
   * Convert a server timestamp to approximate client time.
   * Returns undefined if no clock offset samples have been collected.
   *
   * @param serverTimestamp - A timestamp from the server's clock
   * @returns The approximate client time, or undefined if clock offset unknown
   */
  toClientTime(serverTimestamp: number): number | undefined {
    if (this._clockOffset === undefined) {
      return undefined;
    }
    return serverTimestamp - this._clockOffset;
  }

  /**
   * Reset all RTT and clock offset measurements.
   * Useful when reconnecting or when measurements become invalid.
   */
  reset(initialRTT?: number, initialJitter?: number): void {
    this._smoothedRTT = initialRTT ?? 100;
    this._jitter = initialJitter ?? 20;
    this._sampleCount = 0;
    this._lastPingSentAt = undefined;
    this._lastPingTimestamp = undefined;
    this._clockOffset = undefined;
    this._clockOffsetSampleCount = 0;
  }
}
