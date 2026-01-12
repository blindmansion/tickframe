import { describe, expect, it } from "bun:test";
import {
  InputBuffer,
  gatherInputs,
  resimulate,
  number,
  schema,
  type TickFn,
  type ApplyInputFn,
} from "tickframe";

// =============================================================================
// Test Fixtures
// =============================================================================

// Simple input schema
interface TestInput {
  dx: number;
  dy: number;
}

// Simple state schema
// x and y are clientAuth since they're modified by inputs
const testStateSchema = schema({
  x: number().clientAuth(),
  y: number().clientAuth(),
  tickCount: number(),
});

type TestState = { x: number; y: number; tickCount: number };

// Apply input function: applies player movement
const testApplyInputFn: ApplyInputFn<typeof testStateSchema, TestInput, object> = (
  _playerId,
  input,
  state
) => {
  state.x += input.dx;
  state.y += input.dy;
};

// Simple tick function: increments tickCount
const testTickFn: TickFn<typeof testStateSchema, object> = (
  _tick,
  state,
  _config
) => {
  state.tickCount++;
};

// =============================================================================
// gatherInputs Tests
// =============================================================================

describe("gatherInputs", () => {
  it("returns empty array when no buffers have inputs at tick", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();
    buffers.set("alice", new InputBuffer());
    buffers.set("bob", new InputBuffer());

    const inputs = gatherInputs(buffers, 0);

    expect(inputs).toEqual([]);
  });

  it("returns empty array for empty buffer map", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const inputs = gatherInputs(buffers, 0);

    expect(inputs).toEqual([]);
  });

  it("gathers input from single player", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();
    const aliceBuffer = new InputBuffer<TestInput>();
    aliceBuffer.set(5, { dx: 1, dy: 2 }, 1000);
    buffers.set("alice", aliceBuffer);

    const inputs = gatherInputs(buffers, 5);

    expect(inputs).toEqual([{ playerId: "alice", input: { dx: 1, dy: 2 } }]);
  });

  it("gathers inputs from multiple players at same tick", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const aliceBuffer = new InputBuffer<TestInput>();
    aliceBuffer.set(10, { dx: 1, dy: 0 }, 1000);
    buffers.set("alice", aliceBuffer);

    const bobBuffer = new InputBuffer<TestInput>();
    bobBuffer.set(10, { dx: 0, dy: 1 }, 1005);
    buffers.set("bob", bobBuffer);

    const inputs = gatherInputs(buffers, 10);

    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toEqual({ playerId: "alice", input: { dx: 1, dy: 0 } });
    expect(inputs[1]).toEqual({ playerId: "bob", input: { dx: 0, dy: 1 } });
  });

  it("returns inputs sorted by playerId", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();

    // Add in non-alphabetical order
    const zebra = new InputBuffer<TestInput>();
    zebra.set(0, { dx: 3, dy: 3 }, 1000);
    buffers.set("zebra", zebra);

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 1, dy: 1 }, 1000);
    buffers.set("alice", alice);

    const mike = new InputBuffer<TestInput>();
    mike.set(0, { dx: 2, dy: 2 }, 1000);
    buffers.set("mike", mike);

    const inputs = gatherInputs(buffers, 0);

    expect(inputs.map((i) => i.playerId)).toEqual(["alice", "mike", "zebra"]);
  });

  it("only includes players who have input at the requested tick", () => {
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 1, dy: 1 }, 1000);
    alice.set(1, { dx: 2, dy: 2 }, 1050);
    buffers.set("alice", alice);

    const bob = new InputBuffer<TestInput>();
    bob.set(1, { dx: 3, dy: 3 }, 1050); // Bob only has input at tick 1
    buffers.set("bob", bob);

    const inputsTick0 = gatherInputs(buffers, 0);
    expect(inputsTick0).toHaveLength(1);
    expect(inputsTick0[0].playerId).toBe("alice");

    const inputsTick1 = gatherInputs(buffers, 1);
    expect(inputsTick1).toHaveLength(2);
  });
});

// =============================================================================
// resimulate Tests
// =============================================================================

describe("resimulate", () => {
  it("returns 0 ticks when fromTick equals toTick", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const result = resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 5,
      toTick: 5,
    });

    expect(result.ticksSimulated).toBe(0);
    expect(state.tickCount).toBe(0);
  });

  it("simulates a single tick", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 10, dy: 20 }, 1000);
    buffers.set("alice", alice);

    const result = resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 0,
      toTick: 1,
    });

    expect(result.ticksSimulated).toBe(1);
    expect(state.x).toBe(10);
    expect(state.y).toBe(20);
    expect(state.tickCount).toBe(1);
  });

  it("simulates multiple ticks in sequence", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 1, dy: 0 }, 1000);
    alice.set(1, { dx: 1, dy: 0 }, 1050);
    alice.set(2, { dx: 1, dy: 0 }, 1100);
    buffers.set("alice", alice);

    const result = resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 0,
      toTick: 3,
    });

    expect(result.ticksSimulated).toBe(3);
    expect(state.x).toBe(3);
    expect(state.tickCount).toBe(3);
  });

  it("simulates from non-zero starting tick", () => {
    const state: TestState = { x: 100, y: 100, tickCount: 10 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(10, { dx: 5, dy: 5 }, 1500);
    alice.set(11, { dx: 5, dy: 5 }, 1550);
    buffers.set("alice", alice);

    const result = resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 10,
      toTick: 12,
    });

    expect(result.ticksSimulated).toBe(2);
    expect(state.x).toBe(110);
    expect(state.y).toBe(110);
    expect(state.tickCount).toBe(12);
  });

  it("applies inputs from multiple players", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 1, dy: 0 }, 1000);
    buffers.set("alice", alice);

    const bob = new InputBuffer<TestInput>();
    bob.set(0, { dx: 0, dy: 1 }, 1005);
    buffers.set("bob", bob);

    resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 0,
      toTick: 1,
    });

    expect(state.x).toBe(1);
    expect(state.y).toBe(1);
  });

  it("handles ticks with no inputs", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();
    buffers.set("alice", new InputBuffer<TestInput>());

    const result = resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 0,
      toTick: 5,
    });

    expect(result.ticksSimulated).toBe(5);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(state.tickCount).toBe(5);
  });

  it("handles sparse inputs (not every tick has input)", () => {
    const state: TestState = { x: 0, y: 0, tickCount: 0 };
    const buffers = new Map<string, InputBuffer<TestInput>>();

    const alice = new InputBuffer<TestInput>();
    alice.set(0, { dx: 1, dy: 0 }, 1000); // Input at tick 0
    // No input at tick 1
    alice.set(2, { dx: 1, dy: 0 }, 1100); // Input at tick 2
    buffers.set("alice", alice);

    resimulate({
      applyInputFn: testApplyInputFn,
      tickFn: testTickFn,
      schema: testStateSchema,
      inputBuffers: buffers,
      config: {},
      state,
      fromTick: 0,
      toTick: 3,
    });

    expect(state.x).toBe(2); // Only 2 inputs applied
    expect(state.tickCount).toBe(3); // But 3 ticks ran
  });

  describe("onTick callback", () => {
    it("is called after each tick", () => {
      const state: TestState = { x: 0, y: 0, tickCount: 0 };
      const buffers = new Map<string, InputBuffer<TestInput>>();
      buffers.set("alice", new InputBuffer<TestInput>());

      const ticksCalled: number[] = [];

      resimulate({
        applyInputFn: testApplyInputFn,
        tickFn: testTickFn,
        schema: testStateSchema,
        inputBuffers: buffers,
        config: {},
        state,
        fromTick: 5,
        toTick: 8,
        onTick: (tick) => ticksCalled.push(tick),
      });

      expect(ticksCalled).toEqual([5, 6, 7]);
    });

    it("receives the mutated state", () => {
      const state: TestState = { x: 0, y: 0, tickCount: 0 };
      const buffers = new Map<string, InputBuffer<TestInput>>();

      const alice = new InputBuffer<TestInput>();
      alice.set(0, { dx: 10, dy: 0 }, 1000);
      buffers.set("alice", alice);

      const stateSnapshots: number[] = [];

      resimulate({
        applyInputFn: testApplyInputFn,
        tickFn: testTickFn,
        schema: testStateSchema,
        inputBuffers: buffers,
        config: {},
        state,
        fromTick: 0,
        toTick: 3,
        onTick: (_tick, s) => stateSnapshots.push(s.x),
      });

      // Only tick 0 had input, so x is 10 after tick 0, then stays 10
      expect(stateSnapshots).toEqual([10, 10, 10]);
    });

    it("can be used to save states to a buffer", () => {
      const state: TestState = { x: 0, y: 0, tickCount: 0 };
      const buffers = new Map<string, InputBuffer<TestInput>>();

      const alice = new InputBuffer<TestInput>();
      alice.set(0, { dx: 1, dy: 0 }, 1000);
      alice.set(1, { dx: 1, dy: 0 }, 1050);
      buffers.set("alice", alice);

      const savedStates = new Map<number, TestState>();

      resimulate({
        applyInputFn: testApplyInputFn,
        tickFn: testTickFn,
        schema: testStateSchema,
        inputBuffers: buffers,
        config: {},
        state,
        fromTick: 0,
        toTick: 2,
        onTick: (tick, s) => savedStates.set(tick, structuredClone(s)),
      });

      expect(savedStates.get(0)).toEqual({ x: 1, y: 0, tickCount: 1 });
      expect(savedStates.get(1)).toEqual({ x: 2, y: 0, tickCount: 2 });
    });
  });

  describe("validation", () => {
    it("throws ValidationError for invalid state produced by tickFn", () => {
      const brokenTickFn: TickFn<typeof testStateSchema, object> = (
        _tick,
        state
      ) => {
        // @ts-expect-error intentionally breaking state
        state.x = "not a number";
      };

      const state: TestState = { x: 0, y: 0, tickCount: 0 };
      const buffers = new Map<string, InputBuffer<TestInput>>();

      expect(() =>
        resimulate({
          applyInputFn: testApplyInputFn,
          tickFn: brokenTickFn,
          schema: testStateSchema,
          inputBuffers: buffers,
          config: {},
          state,
          fromTick: 0,
          toTick: 1,
        })
      ).toThrow();
    });
  });

  describe("determinism", () => {
    it("produces same result regardless of input buffer insertion order", () => {
      // Create buffers with players added in different orders
      const buffers1 = new Map<string, InputBuffer<TestInput>>();
      const buffers2 = new Map<string, InputBuffer<TestInput>>();

      // Order 1: alice, bob, charlie
      const a1 = new InputBuffer<TestInput>();
      a1.set(0, { dx: 1, dy: 0 }, 1000);
      buffers1.set("alice", a1);

      const b1 = new InputBuffer<TestInput>();
      b1.set(0, { dx: 0, dy: 2 }, 1005);
      buffers1.set("bob", b1);

      const c1 = new InputBuffer<TestInput>();
      c1.set(0, { dx: 0, dy: 0 }, 1010);
      buffers1.set("charlie", c1);

      // Order 2: charlie, alice, bob
      const c2 = new InputBuffer<TestInput>();
      c2.set(0, { dx: 0, dy: 0 }, 1010);
      buffers2.set("charlie", c2);

      const a2 = new InputBuffer<TestInput>();
      a2.set(0, { dx: 1, dy: 0 }, 1000);
      buffers2.set("alice", a2);

      const b2 = new InputBuffer<TestInput>();
      b2.set(0, { dx: 0, dy: 2 }, 1005);
      buffers2.set("bob", b2);

      const state1: TestState = { x: 0, y: 0, tickCount: 0 };
      const state2: TestState = { x: 0, y: 0, tickCount: 0 };

      resimulate({
        applyInputFn: testApplyInputFn,
        tickFn: testTickFn,
        schema: testStateSchema,
        inputBuffers: buffers1,
        config: {},
        state: state1,
        fromTick: 0,
        toTick: 1,
      });

      resimulate({
        applyInputFn: testApplyInputFn,
        tickFn: testTickFn,
        schema: testStateSchema,
        inputBuffers: buffers2,
        config: {},
        state: state2,
        fromTick: 0,
        toTick: 1,
      });

      expect(state1).toEqual(state2);
    });
  });
});
