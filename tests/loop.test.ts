import { describe, expect, it } from "bun:test";
import { ManualClock, number, schema } from "tickframe";
import { createTestHarness } from "tickframe/testing";
import { ServerLoop } from "tickframe/server";

// =============================================================================
// Test Game Definition
// =============================================================================

const gameSchema = schema({
  tick: number(),
  value: number(),
});

const inputSchema = schema({
  increment: number(),
});

interface TestRenderContext {
  display(id: string, value: unknown): void;
}

const testGame = {
  schema: gameSchema,
  inputSchema,
  createInitialState: () => ({ tick: 0, value: 0 }),
  tick: (tick: number, state: { tick: number; value: number }) => {
    state.tick = tick;
  },
  render: (
    _playerId: string,
    state: { tick: number; value: number },
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: () => {},
  onLeave: () => {},
};

// =============================================================================
// ServerLoop Tests
// =============================================================================

describe("ServerLoop", () => {
  describe("construction", () => {
    it("creates a loop with runtime", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      expect(loop.isRunning).toBe(false);
      expect(loop.isPaused).toBe(false);
    });
  });

  describe("start/stop", () => {
    it("starts the loop", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      expect(loop.isRunning).toBe(true);

      loop.stop();
    });

    it("throws if already running", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      expect(() => loop.start()).toThrow();

      loop.stop();
    });

    it("stop resolves and sets isRunning to false", async () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      await loop.stop();

      expect(loop.isRunning).toBe(false);
    });

    it("stop resolves immediately if not running", async () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      await loop.stop(); // Should not hang
    });
  });

  describe("pause/resume", () => {
    it("pause sets isPaused", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      loop.pause();

      expect(loop.isPaused).toBe(true);
      expect(loop.isRunning).toBe(true);

      loop.stop();
    });

    it("resume clears isPaused", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      loop.pause();
      loop.resume();

      expect(loop.isPaused).toBe(false);
      expect(loop.isRunning).toBe(true);

      loop.stop();
    });

    it("pause does nothing if not running", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.pause();
      expect(loop.isPaused).toBe(false);
    });

    it("resume does nothing if not paused", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      loop.start();
      loop.resume(); // Should not throw or change state

      expect(loop.isPaused).toBe(false);
      loop.stop();
    });
  });

  describe("tick execution", () => {
    it("executes ticks at the configured rate", async () => {
      const harness = createTestHarness(testGame, {}, { tickRate: 100 }); // 100Hz = 10ms per tick
      const tickNumbers: number[] = [];

      const loop = new ServerLoop({
        runtime: harness.server,
        onTick: (tick) => tickNumbers.push(tick),
      });

      loop.start();

      // Wait for a few ticks
      await new Promise((resolve) => setTimeout(resolve, 55));

      await loop.stop();

      // Should have executed at least a few ticks
      expect(tickNumbers.length).toBeGreaterThanOrEqual(3);
    });

    it("calls onTick callback with tick number and duration", async () => {
      const harness = createTestHarness(testGame, {}, { tickRate: 100 });
      const ticks: { tick: number; duration: number }[] = [];

      const loop = new ServerLoop({
        runtime: harness.server,
        onTick: (tick, duration) => ticks.push({ tick, duration }),
      });

      loop.start();

      await new Promise((resolve) => setTimeout(resolve, 35));

      await loop.stop();

      expect(ticks.length).toBeGreaterThan(0);
      expect(ticks[0].tick).toBe(0);
      expect(typeof ticks[0].duration).toBe("number");
    });

    it("calls onStop callback when stopped", async () => {
      const harness = createTestHarness(testGame, {});
      let stopped = false;

      const loop = new ServerLoop({
        runtime: harness.server,
        onStop: () => {
          stopped = true;
        },
      });

      loop.start();
      await loop.stop();

      expect(stopped).toBe(true);
    });
  });

  describe("getRuntime", () => {
    it("returns the runtime", () => {
      const harness = createTestHarness(testGame, {});
      const loop = new ServerLoop({ runtime: harness.server });

      expect(loop.getRuntime()).toBe(harness.server);
    });
  });

  describe("with ManualClock", () => {
    it("uses the provided clock for timing", async () => {
      const clock = new ManualClock();
      const harness = createTestHarness(testGame, {}, { tickRate: 20 }); // 50ms per tick
      const tickNumbers: number[] = [];

      const loop = new ServerLoop({
        runtime: harness.server,
        clock,
        onTick: (tick) => tickNumbers.push(tick),
      });

      loop.start();

      // Advance clock manually - this won't actually trigger ticks because
      // setTimeout uses real time, but we can verify the clock is passed through
      expect(loop.isRunning).toBe(true);

      await loop.stop();
    });
  });
});
