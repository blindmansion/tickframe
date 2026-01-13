import { describe, expect, it } from "bun:test";
import { DEFAULT_CLOCK, ManualClock, TickSynchronizer } from "tickframe";

// =============================================================================
// ManualClock Tests
// =============================================================================

describe("ManualClock", () => {
  it("starts at 0 by default", () => {
    const clock = new ManualClock();
    expect(clock.now()).toBe(0);
  });

  it("starts at specified initial time", () => {
    const clock = new ManualClock(1000);
    expect(clock.now()).toBe(1000);
  });

  it("advances time", () => {
    const clock = new ManualClock();
    clock.advance(100);
    expect(clock.now()).toBe(100);

    clock.advance(50);
    expect(clock.now()).toBe(150);
  });

  it("sets time to specific value", () => {
    const clock = new ManualClock();
    clock.set(500);
    expect(clock.now()).toBe(500);

    clock.set(200);
    expect(clock.now()).toBe(200);
  });

  it("throws on negative advance", () => {
    const clock = new ManualClock();
    expect(() => clock.advance(-10)).toThrow("negative");
  });

  it("throws on negative set", () => {
    const clock = new ManualClock();
    expect(() => clock.set(-10)).toThrow("negative");
  });
});

describe("DEFAULT_CLOCK", () => {
  it("returns a number", () => {
    const now = DEFAULT_CLOCK.now();
    expect(typeof now).toBe("number");
  });

  it("returns increasing values", () => {
    const t1 = DEFAULT_CLOCK.now();
    // Small busy wait
    let x = 0;
    for (let i = 0; i < 10000; i++) x += i;
    void x;
    const t2 = DEFAULT_CLOCK.now();
    expect(t2).toBeGreaterThanOrEqual(t1);
  });
});

// =============================================================================
// TickSynchronizer Tests
// =============================================================================

describe("TickSynchronizer", () => {
  const msPerTick = 50; // 20Hz

  describe("initialization", () => {
    it("starts with default RTT estimate", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      expect(sync.smoothedRTT).toBe(100);
      expect(sync.jitter).toBe(20);
      expect(sync.sampleCount).toBe(0);
    });

    it("accepts custom initial RTT", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick,
        initialRTT: 200,
        initialJitter: 50,
      });

      expect(sync.smoothedRTT).toBe(200);
      expect(sync.jitter).toBe(50);
    });
  });

  describe("ping/pong RTT measurement", () => {
    it("creates ping timestamp from clock", () => {
      const clock = new ManualClock(1000);
      const sync = new TickSynchronizer({ clock, msPerTick });

      const timestamp = sync.createPingTimestamp();

      expect(timestamp).toBe(1000);
    });

    it("calculates RTT from pong", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      clock.set(0);
      const pingTs = sync.createPingTimestamp();

      clock.set(100); // 100ms later
      sync.onPongReceived(pingTs);

      expect(sync.smoothedRTT).toBe(100);
      expect(sync.sampleCount).toBe(1);
    });

    it("smooths RTT over multiple samples", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick,
        rttSmoothing: 0.9,
      });

      // First sample: 100ms
      clock.set(0);
      const ts1 = sync.createPingTimestamp();
      clock.set(100);
      sync.onPongReceived(ts1);
      expect(sync.smoothedRTT).toBe(100);

      // Second sample: 200ms - should smooth towards it
      clock.set(200);
      const ts2 = sync.createPingTimestamp();
      clock.set(400);
      sync.onPongReceived(ts2);

      // With 0.9 smoothing: 0.9 * 100 + 0.1 * 200 = 110
      expect(sync.smoothedRTT).toBeCloseTo(110, 1);
    });

    it("tracks jitter", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      // First sample: 100ms
      clock.set(0);
      const ts1 = sync.createPingTimestamp();
      clock.set(100);
      sync.onPongReceived(ts1);

      // Second sample: 150ms (50ms deviation)
      clock.set(200);
      const ts2 = sync.createPingTimestamp();
      clock.set(350);
      sync.onPongReceived(ts2);

      // Jitter should reflect the variance
      expect(sync.jitter).toBeGreaterThan(0);
    });

    it("ignores invalid (negative) RTT measurements", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      clock.set(100);
      sync.onPongReceived(200); // Would be -100ms RTT

      expect(sync.sampleCount).toBe(0); // Should not count
      expect(sync.smoothedRTT).toBe(100); // Should keep initial
    });
  });

  describe("getTicksAhead", () => {
    it("calculates ticks ahead based on RTT", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
      });

      // RTT=100, one-way=50ms, at 50ms/tick = 1 tick ahead
      expect(sync.getTicksAhead()).toBe(1);
    });

    it("adds jitter buffer", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 50, // 50ms jitter
        bufferTicks: 0,
      });

      // one-way=50ms + jitter=50ms = 100ms = 2 ticks
      expect(sync.getTicksAhead()).toBe(2);
    });

    it("adds safety buffer ticks", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 3,
      });

      // 1 tick from RTT + 3 buffer = 4 ticks
      expect(sync.getTicksAhead()).toBe(4);
    });

    it("rounds up fractional ticks", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 60, // one-way=30ms = 0.6 ticks, rounds up to 1
        initialJitter: 0,
        bufferTicks: 0,
      });

      expect(sync.getTicksAhead()).toBe(1);
    });
  });

  describe("getTargetTick", () => {
    it("calculates target tick from server tick", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 2,
      });

      // ticksAhead = 1 (from RTT) + 2 (buffer) = 3
      // lastServerTick is stale by ~one-way (RTT/2) => 50ms => 1 tick
      // Target = serverTick + ticksInTransit + ticksAhead = serverTick + 1 + 3
      expect(sync.getTargetTick(10)).toBe(14);
      expect(sync.getTargetTick(100)).toBe(104);
    });
  });

  describe("getTicksToRun", () => {
    it("returns 1 tick when no server state received", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      const result = sync.getTicksToRun(0, undefined);

      expect(result.ticksToRun).toBe(1);
    });

    it("returns ticks needed to catch up when behind", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
      });

      // ticksAhead = 1
      // ticksInTransit = 1
      // serverTick = 10, target = 12
      // currentTick = 8, need to catch up by 4
      const result = sync.getTicksToRun(8, 10);

      expect(result.targetTick).toBe(12);
      expect(result.tickDelta).toBe(4);
      expect(result.ticksToRun).toBe(4);
    });

    it("caps catch-up ticks to maxTicksPerFrame", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
        maxTicksPerFrame: 3,
      });

      // Need to catch up by 10 ticks, but max is 3
      const result = sync.getTicksToRun(0, 10);

      expect(result.ticksToRun).toBe(3);
      expect(result.tickDelta).toBe(12); // Still reports full delta
    });

    it("returns 0 ticks when way ahead", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
      });

      // ticksAhead = 1, ticksInTransit = 1, target = 12
      // currentTick = 20, we're 8 ticks ahead
      const result = sync.getTicksToRun(20, 10);

      expect(result.ticksToRun).toBe(0);
      expect(result.tickDelta).toBe(-8);
    });

    it("returns 1 tick when on target", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
      });

      // ticksAhead = 1, ticksInTransit = 1, target = 12
      // currentTick = 12, we're exactly on target
      const result = sync.getTicksToRun(12, 10);

      expect(result.ticksToRun).toBe(1);
      expect(result.tickDelta).toBe(0);
    });

    it("returns 1 tick when slightly ahead", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        initialRTT: 100,
        initialJitter: 0,
        bufferTicks: 0,
      });

      // ticksAhead = 1, ticksInTransit = 1, target = 12
      // currentTick = 13, we're 1 tick ahead (delta = -1)
      const result = sync.getTicksToRun(13, 10);

      expect(result.ticksToRun).toBe(1);
      expect(result.tickDelta).toBe(-1);
    });
  });

  describe("shouldSendPing", () => {
    it("returns true when no ping has been sent", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      expect(sync.shouldSendPing()).toBe(true);
    });

    it("returns false immediately after sending ping", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      sync.createPingTimestamp();

      expect(sync.shouldSendPing(1000)).toBe(false);
    });

    it("returns true after interval has passed", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      clock.set(0);
      sync.createPingTimestamp();

      clock.set(500);
      expect(sync.shouldSendPing(1000)).toBe(false);

      clock.set(1000);
      expect(sync.shouldSendPing(1000)).toBe(true);
    });

    it("respects custom interval", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      clock.set(0);
      sync.createPingTimestamp();

      clock.set(100);
      expect(sync.shouldSendPing(100)).toBe(true);
      expect(sync.shouldSendPing(200)).toBe(false);
    });
  });

  describe("reset", () => {
    it("resets all measurements to defaults", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      // Take some measurements
      clock.set(0);
      const ts = sync.createPingTimestamp();
      clock.set(150);
      sync.onPongReceived(ts);

      expect(sync.sampleCount).toBe(1);
      expect(sync.smoothedRTT).toBe(150);

      // Reset
      sync.reset();

      expect(sync.sampleCount).toBe(0);
      expect(sync.smoothedRTT).toBe(100);
      expect(sync.jitter).toBe(20);
      expect(sync.shouldSendPing()).toBe(true);
    });

    it("accepts custom reset values", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({ clock, msPerTick });

      sync.reset(200, 50);

      expect(sync.smoothedRTT).toBe(200);
      expect(sync.jitter).toBe(50);
    });
  });

  describe("integration scenario", () => {
    it("maintains sync through realistic scenario", () => {
      const clock = new ManualClock();
      const sync = new TickSynchronizer({
        clock,
        msPerTick: 50,
        bufferTicks: 1,
      });

      // Initial state
      let clientTick = 0;
      let serverTick = 0;

      // Measure RTT: 80ms round trip
      clock.set(0);
      const pingTs = sync.createPingTimestamp();
      clock.set(80);
      sync.onPongReceived(pingTs);

      expect(sync.smoothedRTT).toBe(80);

      // one-way=40ms => ticksInTransit=ceil(40/50)=1
      // ticksAhead = ceil((40 + jitter)/50) + bufferTicks
      // First sample jitter ≈ 8ms, so ticksAhead = ceil(48/50) + 1 = 2

      // Server is at tick 10, client should be at 13
      serverTick = 10;
      const result = sync.getTicksToRun(clientTick, serverTick);

      expect(result.targetTick).toBe(13);
      expect(result.ticksToRun).toBe(5); // maxTicksPerFrame caps it

      // Simulate catching up
      for (let i = 0; i < result.ticksToRun; i++) {
        clientTick++;
      }

      // Now client is at 5, still behind - need more frames
      const result2 = sync.getTicksToRun(clientTick, serverTick);
      expect(result2.ticksToRun).toBe(5);

      // After more catch-up
      for (let i = 0; i < result2.ticksToRun; i++) {
        clientTick++;
      }

      // Now client is at 10, need 3 more to reach target 13
      const result3 = sync.getTicksToRun(clientTick, serverTick);
      expect(result3.ticksToRun).toBe(3);
    });
  });
});
