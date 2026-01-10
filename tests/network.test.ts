import { describe, expect, it } from "bun:test";
import { ManualClock, number, schema, boolean } from "tickframe";
import {
  createNetworkTestHarness,
  INSTANT,
  LAN,
  WIFI,
  MOBILE,
  BAD_MOBILE,
  SeededRandom,
  NetworkSimulator,
  runTicks,
  connectAndSync,
  withPartition,
  withLatencySpike,
  waitForReady,
  measureRTT,
} from "tickframe/testing";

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
  tick: (
    tick: number,
    state: { tick: number; value: number },
    inputs: { playerId: string; input: { increment: number } }[]
  ) => {
    state.tick = tick;
    for (const { input } of inputs) {
      state.value += input.increment;
    }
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
// SeededRandom Tests
// =============================================================================

describe("SeededRandom", () => {
  it("produces deterministic sequences", () => {
    const rng1 = new SeededRandom(42);
    const rng2 = new SeededRandom(42);

    const seq1 = [rng1.next(), rng1.next(), rng1.next()];
    const seq2 = [rng2.next(), rng2.next(), rng2.next()];

    expect(seq1).toEqual(seq2);
  });

  it("produces different sequences for different seeds", () => {
    const rng1 = new SeededRandom(1);
    const rng2 = new SeededRandom(2);

    expect(rng1.next()).not.toBe(rng2.next());
  });

  it("range() produces values in bounds", () => {
    const rng = new SeededRandom(12345);
    for (let i = 0; i < 100; i++) {
      const val = rng.range(10, 20);
      expect(val).toBeGreaterThanOrEqual(10);
      expect(val).toBeLessThan(20);
    }
  });

  it("int() produces integers in bounds", () => {
    const rng = new SeededRandom(12345);
    for (let i = 0; i < 100; i++) {
      const val = rng.int(5, 10);
      expect(val).toBeGreaterThanOrEqual(5);
      expect(val).toBeLessThanOrEqual(10);
      expect(Number.isInteger(val)).toBe(true);
    }
  });

  it("chance() respects probability", () => {
    const rng = new SeededRandom(12345);
    let trueCount = 0;
    const iterations = 10000;

    for (let i = 0; i < iterations; i++) {
      if (rng.chance(0.3)) trueCount++;
    }

    // Should be roughly 30% (within 5% tolerance)
    const ratio = trueCount / iterations;
    expect(ratio).toBeGreaterThan(0.25);
    expect(ratio).toBeLessThan(0.35);
  });
});

// =============================================================================
// NetworkSimulator Tests
// =============================================================================

describe("NetworkSimulator", () => {
  describe("basic delivery", () => {
    it("delivers messages after latency elapses", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(clock, { ...INSTANT, latency: 50 });

      sim.send(new Uint8Array([1, 2, 3]));

      // Before latency
      expect(sim.flush()).toHaveLength(0);
      expect(sim.hasPending()).toBe(true);

      // After latency
      clock.advance(50);
      const messages = sim.flush();
      expect(messages).toHaveLength(1);
      expect(Array.from(messages[0].data)).toEqual([1, 2, 3]);
    });

    it("delivers instantly with INSTANT conditions", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(clock, INSTANT);

      sim.send(new Uint8Array([1]));
      const messages = sim.flush();
      expect(messages).toHaveLength(1);
    });
  });

  describe("packet loss", () => {
    it("drops packets based on packetLoss probability", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(
        clock,
        { ...INSTANT, packetLoss: 0.5 },
        12345
      );

      // Send many packets
      for (let i = 0; i < 100; i++) {
        sim.send(new Uint8Array([i]));
      }

      const messages = sim.flush();
      const stats = sim.getStats();

      // Should have dropped roughly 50%
      expect(stats.messagesDropped).toBeGreaterThan(30);
      expect(stats.messagesDropped).toBeLessThan(70);
      expect(messages.length).toBe(100 - stats.messagesDropped);
    });

    it("100% packet loss drops everything", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(clock, { ...INSTANT, packetLoss: 1 });

      sim.send(new Uint8Array([1]));
      sim.send(new Uint8Array([2]));
      sim.send(new Uint8Array([3]));

      expect(sim.flush()).toHaveLength(0);
      expect(sim.getStats().messagesDropped).toBe(3);
    });
  });

  describe("jitter", () => {
    it("varies delivery times with jitter", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(
        clock,
        { ...INSTANT, latency: 50, jitter: 20 },
        12345
      );

      // Send multiple packets at the same time
      for (let i = 0; i < 10; i++) {
        sim.send(new Uint8Array([i]));
      }

      // After 30ms (latency - jitter), some but not all should be ready
      clock.advance(30);
      const early = sim.flush();

      clock.advance(40); // Now at 70ms (latency + jitter)
      const late = sim.flush();

      // Some should have arrived early, some late
      expect(early.length + late.length).toBe(10);
    });
  });

  describe("packet duplication", () => {
    it("duplicates packets based on probability", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(
        clock,
        { ...INSTANT, packetDuplication: 0.5 },
        12345
      );

      for (let i = 0; i < 100; i++) {
        sim.send(new Uint8Array([i]));
      }

      // Drain with time to ensure duplicates arrive
      clock.advance(100);
      const messages = sim.flush();
      const stats = sim.getStats();

      // Should have more than 100 messages due to duplicates
      expect(stats.messagesDuplicated).toBeGreaterThan(30);
      expect(messages.length).toBeGreaterThan(100);
    });
  });

  describe("ordering", () => {
    it("preserves order when allowReordering is false", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(
        clock,
        { ...INSTANT, latency: 50, jitter: 20, allowReordering: false },
        12345
      );

      for (let i = 0; i < 10; i++) {
        sim.send(new Uint8Array([i]));
      }

      clock.advance(100);
      const messages = sim.flush();

      // Should be in original order
      for (let i = 0; i < messages.length; i++) {
        expect(messages[i].data[0]).toBe(i);
      }
    });
  });

  describe("statistics", () => {
    it("tracks message counts", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(clock, INSTANT);

      sim.send(new Uint8Array([1]));
      sim.send(new Uint8Array([2]));
      sim.flush();

      const stats = sim.getStats();
      expect(stats.messagesSent).toBe(2);
      expect(stats.messagesDelivered).toBe(2);
      expect(stats.messagesDropped).toBe(0);
    });

    it("resetStats clears counters", () => {
      const clock = new ManualClock();
      const sim = new NetworkSimulator(clock, INSTANT);

      sim.send(new Uint8Array([1]));
      sim.flush();
      sim.resetStats();

      const stats = sim.getStats();
      expect(stats.messagesSent).toBe(0);
    });
  });
});

// =============================================================================
// Network Test Harness Tests
// =============================================================================

describe("createNetworkTestHarness", () => {
  describe("basic connectivity", () => {
    it("creates harness with clock", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
      });

      expect(harness.clock).toBe(clock);
      expect(harness.server).toBeDefined();
    });

    it("client receives state after network delay", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 50 },
      });

      const alice = harness.connect("alice");
      expect(alice.runtime.isReady).toBe(false);

      // Server tick broadcasts state
      harness.server.doTick();

      // State is queued but not yet delivered
      expect(alice.runtime.isReady).toBe(false);

      // Advance past latency
      harness.advanceTime(50);

      expect(alice.runtime.isReady).toBe(true);
    });

    it("instant delivery works with INSTANT conditions", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      const alice = harness.connect("alice");
      harness.simulateServerTick();

      expect(alice.runtime.isReady).toBe(true);
    });
  });

  describe("input delivery", () => {
    it("input reaches server after latency", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 30 },
      });

      const alice = connectAndSync(harness, "alice");

      // Send input
      alice.runtime.sendInput({ increment: 5 });

      // Input is queued
      expect(harness.getPendingMessageCount()).toBeGreaterThan(0);

      // Drain network
      harness.drainNetwork();

      // Input should be in server's buffer
      const inputBuffer = harness.server.getInputBuffer("alice");
      expect(inputBuffer).toBeDefined();
    });
  });

  describe("per-player conditions", () => {
    it("allows different conditions per player", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      const alice = harness.connect("alice");
      const bob = harness.connect("bob");

      // Give alice high latency
      alice.setFromServerConditions({ ...INSTANT, latency: 100 });

      // Server tick
      harness.server.doTick();

      // Bob receives immediately (INSTANT), alice waits
      harness.advanceTime(0);
      expect(bob.runtime.isReady).toBe(true);
      expect(alice.runtime.isReady).toBe(false);

      // After alice's latency
      harness.advanceTime(100);
      expect(alice.runtime.isReady).toBe(true);
    });
  });

  describe("network statistics", () => {
    it("tracks messages across all simulators", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      connectAndSync(harness, "alice");
      runTicks(harness, 5);

      const stats = harness.getNetworkStats();
      expect(stats.messagesSent).toBeGreaterThan(0);
      expect(stats.messagesDelivered).toBeGreaterThan(0);
    });
  });
});

// =============================================================================
// Scenario Helper Tests
// =============================================================================

describe("scenario helpers", () => {
  describe("runTicks", () => {
    it("runs multiple server ticks", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      connectAndSync(harness, "alice");
      runTicks(harness, 10);

      expect(harness.server.tick).toBe(11); // Initial + 10 more
    });
  });

  describe("connectAndSync", () => {
    it("returns ready client", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: WIFI,
      });

      const alice = connectAndSync(harness, "alice");
      expect(alice.runtime.isReady).toBe(true);
    });
  });

  describe("withPartition", () => {
    it("drops all packets during partition", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      const alice = connectAndSync(harness, "alice");
      const initialTick = alice.runtime.lastServerTick;

      withPartition(harness, "alice", () => {
        // Run ticks during partition
        runTicks(harness, 5);
      });

      // Client should not have received any updates during partition
      expect(alice.runtime.lastServerTick).toBe(initialTick);

      // After partition, client receives updates again
      runTicks(harness, 1);
      expect(alice.runtime.lastServerTick).toBeGreaterThan(initialTick!);
    });
  });

  describe("withLatencySpike", () => {
    it("increases latency during spike", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 10 },
      });

      const alice = connectAndSync(harness, "alice");

      withLatencySpike(harness, "alice", 500, () => {
        // Verify conditions changed
        expect(alice.fromServerSimulator.conditions.latency).toBe(500);
      });

      // Conditions restored
      expect(alice.fromServerSimulator.conditions.latency).toBe(10);
    });
  });

  describe("waitForReady", () => {
    it("waits until client is ready", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 100 },
      });

      const alice = harness.connect("alice");
      harness.server.doTick();

      expect(alice.runtime.isReady).toBe(false);

      waitForReady(harness, alice);

      expect(alice.runtime.isReady).toBe(true);
    });

    it("throws on timeout", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, packetLoss: 1 }, // 100% loss
      });

      const alice = harness.connect("alice");
      harness.server.doTick();

      expect(() => waitForReady(harness, alice, 100)).toThrow();
    });
  });

  describe("measureRTT", () => {
    it("measures round-trip time", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        // Use INSTANT for this test since measureRTT uses drainNetwork
        // which advances time to deliver all messages
        defaultConditions: INSTANT,
      });

      const alice = connectAndSync(harness, "alice");

      // Manually measure RTT with explicit latency
      alice.setToServerConditions({ ...INSTANT, latency: 25 });
      alice.setFromServerConditions({ ...INSTANT, latency: 25 });

      const startTime = clock.now();
      alice.runtime.sendPing(startTime);

      // Drain delivers ping to server, server responds, pong returns to client
      harness.drainNetwork();

      const pongTimestamp = alice.runtime.lastPongTimestamp;
      expect(pongTimestamp).toBeDefined();

      // RTT is current time (after drain) minus when ping was sent
      const rtt = clock.now() - pongTimestamp!;
      expect(rtt).toBeGreaterThanOrEqual(50); // 25ms each way
    });
  });
});

// =============================================================================
// Sync Behavior Tests
// =============================================================================

describe("sync behavior under network conditions", () => {
  describe("latency", () => {
    it("client receives state updates with expected delay", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 50 },
      });

      const alice = connectAndSync(harness, "alice");
      const serverTick0 = alice.runtime.lastServerTick;

      // Server advances
      harness.server.doTick();

      // Client hasn't received it yet (still in transit)
      expect(alice.runtime.lastServerTick).toBe(serverTick0);

      // After latency
      harness.advanceTime(50);
      expect(alice.runtime.lastServerTick).toBe(serverTick0! + 1);
    });
  });

  describe("packet loss recovery", () => {
    it("client continues functioning after dropped packets", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      const alice = connectAndSync(harness, "alice");

      // Drop 3 state updates
      withPartition(harness, "alice", () => {
        runTicks(harness, 3);
      });

      // Client is stuck at old tick
      const stuckTick = alice.runtime.lastServerTick;

      // Network recovers
      runTicks(harness, 1);

      // Client receives the latest state (skipping the lost ones)
      expect(alice.runtime.lastServerTick).toBeGreaterThan(stuckTick!);
    });
  });

  describe("multiple clients", () => {
    it("clients with different latencies receive at different times", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: INSTANT,
      });

      const alice = connectAndSync(harness, "alice");
      const bob = connectAndSync(harness, "bob");

      // Give different latencies
      alice.setFromServerConditions({ ...INSTANT, latency: 100 });
      bob.setFromServerConditions({ ...INSTANT, latency: 20 });

      const aliceTick = alice.runtime.lastServerTick;
      const bobTick = bob.runtime.lastServerTick;

      // Server tick
      harness.server.doTick();

      // After 20ms: Bob has it, Alice doesn't
      harness.advanceTime(20);
      expect(bob.runtime.lastServerTick).toBe(bobTick! + 1);
      expect(alice.runtime.lastServerTick).toBe(aliceTick);

      // After 100ms total: Alice has it too
      harness.advanceTime(80);
      expect(alice.runtime.lastServerTick).toBe(aliceTick! + 1);
    });
  });

  describe("bidirectional latency", () => {
    it("input and state both experience latency", () => {
      const clock = new ManualClock();
      const harness = createNetworkTestHarness({
        game: testGame,
        config: {},
        clock,
        defaultConditions: { ...INSTANT, latency: 30 },
      });

      const alice = connectAndSync(harness, "alice");

      // Record state before sending input
      const tickBeforeInput = alice.runtime.lastServerTick!;

      // Alice sends input
      alice.runtime.sendInput({ increment: 10 });

      // Verify input is pending (in simulator, not yet at server)
      expect(harness.getPendingMessageCount()).toBeGreaterThan(0);

      // Advance time to deliver input to server
      harness.advanceTime(30);

      // Input has arrived at server
      const inputBuffer = harness.server.getInputBuffer("alice");
      expect(inputBuffer).toBeDefined();

      // Server processes tick (this queues state broadcast)
      harness.server.doTick();

      // State is pending delivery
      expect(harness.getPendingMessageCount()).toBeGreaterThan(0);

      // Advance time to deliver state to alice
      harness.advanceTime(30);

      // Alice should have received the new state
      expect(alice.runtime.lastServerTick).toBe(tickBeforeInput + 1);
    });
  });
});
