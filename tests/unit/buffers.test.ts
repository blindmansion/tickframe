import { describe, it, expect } from "bun:test";
import { schema, number, string, InputBuffer, StateBuffer } from "tickframe";

// =============================================================================
// Test Schema
// =============================================================================

const testSchema = schema({
  x: number(),
  y: number(),
  name: string(),
});

type TestState = typeof testSchema._type;

// =============================================================================
// StateBuffer Tests
// =============================================================================

describe("StateBuffer", () => {
  describe("basic operations", () => {
    it("starts empty with undefined bounds", () => {
      const buffer = new StateBuffer(testSchema);

      expect(buffer.size).toBe(0);
      expect(buffer.oldestTick).toBeUndefined();
      expect(buffer.newestTick).toBeUndefined();
    });

    it("save and load roundtrip", () => {
      const buffer = new StateBuffer(testSchema);
      const state: TestState = { x: 10, y: 20, name: "test" };

      buffer.save(5, state);
      const loaded = buffer.load(5);

      expect(loaded).toEqual(state);
    });

    it("has() returns true for saved ticks", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(0, { x: 0, y: 0, name: "a" });
      buffer.save(5, { x: 1, y: 1, name: "b" });

      expect(buffer.has(0)).toBe(true);
      expect(buffer.has(5)).toBe(true);
      expect(buffer.has(1)).toBe(false);
      expect(buffer.has(10)).toBe(false);
    });

    it("load() returns undefined for missing ticks", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(5, { x: 0, y: 0, name: "test" });

      expect(buffer.load(0)).toBeUndefined();
      expect(buffer.load(4)).toBeUndefined();
      expect(buffer.load(6)).toBeUndefined();
    });
  });

  describe("deep cloning", () => {
    it("modifying original after save does not affect buffer", () => {
      const buffer = new StateBuffer(testSchema);
      const state: TestState = { x: 10, y: 20, name: "original" };

      buffer.save(0, state);

      // Modify original
      state.x = 999;
      state.name = "modified";

      // Buffer should have original values
      const loaded = buffer.load(0);
      expect(loaded!.x).toBe(10);
      expect(loaded!.name).toBe("original");
    });

    it("modifying loaded value does not affect buffer", () => {
      const buffer = new StateBuffer(testSchema);
      buffer.save(0, { x: 10, y: 20, name: "test" });

      // Load and modify
      const loaded1 = buffer.load(0)!;
      loaded1.x = 999;

      // Load again - should still have original
      const loaded2 = buffer.load(0)!;
      expect(loaded2.x).toBe(10);
    });
  });

  describe("validation", () => {
    it("save() throws for invalid state", () => {
      const buffer = new StateBuffer(testSchema);

      expect(() => {
        // @ts-expect-error - intentionally invalid
        buffer.save(0, { x: "not a number", y: 0, name: "test" });
      }).toThrow();
    });

    it("save() throws for missing fields", () => {
      const buffer = new StateBuffer(testSchema);

      expect(() => {
        // @ts-expect-error - intentionally invalid
        buffer.save(0, { x: 0, y: 0 });
      }).toThrow();
    });
  });

  describe("tick bounds and size", () => {
    it("tracks oldestTick and newestTick", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(5, { x: 0, y: 0, name: "a" });
      expect(buffer.oldestTick).toBe(5);
      expect(buffer.newestTick).toBe(5);

      buffer.save(10, { x: 0, y: 0, name: "b" });
      expect(buffer.oldestTick).toBe(5);
      expect(buffer.newestTick).toBe(10);

      buffer.save(2, { x: 0, y: 0, name: "c" });
      expect(buffer.oldestTick).toBe(2);
      expect(buffer.newestTick).toBe(10);
    });

    it("size increments for new saves", () => {
      const buffer = new StateBuffer(testSchema);

      expect(buffer.size).toBe(0);

      buffer.save(0, { x: 0, y: 0, name: "a" });
      expect(buffer.size).toBe(1);

      buffer.save(1, { x: 0, y: 0, name: "b" });
      expect(buffer.size).toBe(2);

      buffer.save(5, { x: 0, y: 0, name: "c" });
      expect(buffer.size).toBe(3);
    });

    it("size stays same when overwriting same tick", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(5, { x: 1, y: 1, name: "first" });
      expect(buffer.size).toBe(1);

      buffer.save(5, { x: 2, y: 2, name: "second" });
      expect(buffer.size).toBe(1);

      // Verify it was overwritten
      expect(buffer.load(5)!.name).toBe("second");
    });
  });

  describe("ring buffer and capacity", () => {
    it("respects custom capacity", () => {
      const buffer = new StateBuffer(testSchema, 4);

      // Fill to capacity
      for (let i = 0; i < 4; i++) {
        buffer.save(i, { x: i, y: i, name: `tick${i}` });
      }

      expect(buffer.size).toBe(4);
      expect(buffer.has(0)).toBe(true);
      expect(buffer.has(3)).toBe(true);
    });

    it("prunes old entries when capacity exceeded", () => {
      const buffer = new StateBuffer(testSchema, 4);

      // Save ticks 0-3
      for (let i = 0; i < 4; i++) {
        buffer.save(i, { x: i, y: i, name: `tick${i}` });
      }

      // Save tick 4 - should prune tick 0
      buffer.save(4, { x: 4, y: 4, name: "tick4" });

      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(1)).toBe(true);
      expect(buffer.has(4)).toBe(true);
      expect(buffer.oldestTick).toBe(1);
      expect(buffer.newestTick).toBe(4);
    });

    it("handles wrapping around the ring buffer", () => {
      const buffer = new StateBuffer(testSchema, 4);

      // Fill with ticks 0-3
      for (let i = 0; i < 4; i++) {
        buffer.save(i, { x: i, y: i, name: `tick${i}` });
      }

      // Add ticks 4-7, wrapping around
      for (let i = 4; i < 8; i++) {
        buffer.save(i, { x: i, y: i, name: `tick${i}` });
      }

      // Should only have ticks 4-7
      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(3)).toBe(false);
      expect(buffer.has(4)).toBe(true);
      expect(buffer.has(7)).toBe(true);
      expect(buffer.oldestTick).toBe(4);
      expect(buffer.newestTick).toBe(7);
      expect(buffer.size).toBe(4);
    });

    it("correctly retrieves values after wrap", () => {
      const buffer = new StateBuffer(testSchema, 4);

      // Fill and wrap
      for (let i = 0; i < 6; i++) {
        buffer.save(i, { x: i * 10, y: i * 20, name: `t${i}` });
      }

      // Check values in current range
      expect(buffer.load(2)).toEqual({ x: 20, y: 40, name: "t2" });
      expect(buffer.load(5)).toEqual({ x: 50, y: 100, name: "t5" });
    });
  });

  describe("clear", () => {
    it("resets everything", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(0, { x: 0, y: 0, name: "a" });
      buffer.save(5, { x: 1, y: 1, name: "b" });
      buffer.save(10, { x: 2, y: 2, name: "c" });

      buffer.clear();

      expect(buffer.size).toBe(0);
      expect(buffer.oldestTick).toBeUndefined();
      expect(buffer.newestTick).toBeUndefined();
      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(5)).toBe(false);
      expect(buffer.has(10)).toBe(false);
    });
  });

  describe("edge cases", () => {
    it("handles non-sequential tick storage", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(100, { x: 1, y: 1, name: "a" });
      buffer.save(50, { x: 2, y: 2, name: "b" });
      buffer.save(200, { x: 3, y: 3, name: "c" });

      expect(buffer.has(100)).toBe(true);
      expect(buffer.has(50)).toBe(true);
      expect(buffer.has(200)).toBe(true);
      expect(buffer.load(100)!.x).toBe(1);
      expect(buffer.load(50)!.x).toBe(2);
      expect(buffer.load(200)!.x).toBe(3);
    });

    it("handles large tick numbers", () => {
      const buffer = new StateBuffer(testSchema);

      buffer.save(1_000_000, { x: 1, y: 1, name: "big" });

      expect(buffer.has(1_000_000)).toBe(true);
      expect(buffer.load(1_000_000)!.name).toBe("big");
    });

    it("handles sparse storage within capacity", () => {
      const buffer = new StateBuffer(testSchema, 100);

      // Save only at ticks 0, 50, 99
      buffer.save(0, { x: 0, y: 0, name: "first" });
      buffer.save(50, { x: 50, y: 50, name: "middle" });
      buffer.save(99, { x: 99, y: 99, name: "last" });

      expect(buffer.size).toBe(3);
      expect(buffer.has(0)).toBe(true);
      expect(buffer.has(25)).toBe(false);
      expect(buffer.has(50)).toBe(true);
      expect(buffer.has(75)).toBe(false);
      expect(buffer.has(99)).toBe(true);
    });
  });
});

// =============================================================================
// InputBuffer Tests
// =============================================================================

type TestInput = { dx: number; dy: number; action: string };

describe("InputBuffer", () => {
  describe("basic operations", () => {
    it("starts empty with undefined bounds", () => {
      const buffer = new InputBuffer<TestInput>();

      expect(buffer.size).toBe(0);
      expect(buffer.oldestTick).toBeUndefined();
      expect(buffer.newestTick).toBeUndefined();
    });

    it("set and get roundtrip", () => {
      const buffer = new InputBuffer<TestInput>();
      const input: TestInput = { dx: 1, dy: -1, action: "jump" };

      buffer.set(5, input, 1000);
      const retrieved = buffer.get(5);

      expect(retrieved).toEqual(input);
    });

    it("has() returns true for set ticks", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(5, { dx: 1, dy: 1, action: "b" }, 1100);

      expect(buffer.has(0)).toBe(true);
      expect(buffer.has(5)).toBe(true);
      expect(buffer.has(1)).toBe(false);
      expect(buffer.has(10)).toBe(false);
    });

    it("get() returns undefined for missing ticks", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 0, dy: 0, action: "test" }, 1000);

      expect(buffer.get(0)).toBeUndefined();
      expect(buffer.get(4)).toBeUndefined();
      expect(buffer.get(6)).toBeUndefined();
    });
  });

  describe("reference behavior (no cloning)", () => {
    it("returns same object reference", () => {
      const buffer = new InputBuffer<TestInput>();
      const input: TestInput = { dx: 1, dy: 2, action: "test" };

      buffer.set(0, input, 1000);
      const retrieved = buffer.get(0);

      // Should be same reference
      expect(retrieved).toBe(input);
    });

    it("modifying retrieved input affects buffer", () => {
      const buffer = new InputBuffer<TestInput>();
      const input: TestInput = { dx: 1, dy: 2, action: "original" };

      buffer.set(0, input, 1000);

      // Modify via retrieved reference
      const retrieved = buffer.get(0)!;
      retrieved.action = "modified";

      // Buffer reflects change
      expect(buffer.get(0)!.action).toBe("modified");
    });
  });

  describe("getRange()", () => {
    it("returns inputs in tick order", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(1, { dx: 1, dy: 1, action: "b" }, 1050);
      buffer.set(2, { dx: 2, dy: 2, action: "c" }, 1100);

      const range = buffer.getRange(0, 2);

      expect(range).toHaveLength(3);
      expect(range[0]).toEqual({ tick: 0, timestamp: 1000, input: { dx: 0, dy: 0, action: "a" } });
      expect(range[1]).toEqual({ tick: 1, timestamp: 1050, input: { dx: 1, dy: 1, action: "b" } });
      expect(range[2]).toEqual({ tick: 2, timestamp: 1100, input: { dx: 2, dy: 2, action: "c" } });
    });

    it("handles sparse inputs (gaps)", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(5, { dx: 5, dy: 5, action: "b" }, 1250);
      buffer.set(10, { dx: 10, dy: 10, action: "c" }, 1500);

      const range = buffer.getRange(0, 10);

      // Only 3 inputs despite range of 11 ticks
      expect(range).toHaveLength(3);
      expect(range[0].tick).toBe(0);
      expect(range[1].tick).toBe(5);
      expect(range[2].tick).toBe(10);
    });

    it("returns empty array for range with no inputs", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(10, { dx: 10, dy: 10, action: "b" }, 1500);

      const range = buffer.getRange(5, 8);

      expect(range).toHaveLength(0);
    });

    it("returns partial results for partially filled range", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 5, dy: 5, action: "only" }, 1250);

      const range = buffer.getRange(0, 10);

      expect(range).toHaveLength(1);
      expect(range[0].tick).toBe(5);
    });
  });

  describe("tick bounds and size", () => {
    it("tracks oldestTick and newestTick", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 0, dy: 0, action: "a" }, 1000);
      expect(buffer.oldestTick).toBe(5);
      expect(buffer.newestTick).toBe(5);

      buffer.set(10, { dx: 0, dy: 0, action: "b" }, 1250);
      expect(buffer.oldestTick).toBe(5);
      expect(buffer.newestTick).toBe(10);

      buffer.set(2, { dx: 0, dy: 0, action: "c" }, 850);
      expect(buffer.oldestTick).toBe(2);
      expect(buffer.newestTick).toBe(10);
    });

    it("size increments for new sets", () => {
      const buffer = new InputBuffer<TestInput>();

      expect(buffer.size).toBe(0);

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      expect(buffer.size).toBe(1);

      buffer.set(1, { dx: 0, dy: 0, action: "b" }, 1050);
      expect(buffer.size).toBe(2);
    });

    it("size stays same when overwriting same tick", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 1, dy: 1, action: "first" }, 1000);
      expect(buffer.size).toBe(1);

      buffer.set(5, { dx: 2, dy: 2, action: "second" }, 1010);
      expect(buffer.size).toBe(1);

      expect(buffer.get(5)!.action).toBe("second");
    });
  });

  describe("ring buffer and capacity", () => {
    it("respects custom capacity", () => {
      const buffer = new InputBuffer<TestInput>(4);

      for (let i = 0; i < 4; i++) {
        buffer.set(i, { dx: i, dy: i, action: `t${i}` }, 1000 + i * 50);
      }

      expect(buffer.size).toBe(4);
      expect(buffer.has(0)).toBe(true);
      expect(buffer.has(3)).toBe(true);
    });

    it("prunes old entries when capacity exceeded", () => {
      const buffer = new InputBuffer<TestInput>(4);

      for (let i = 0; i < 4; i++) {
        buffer.set(i, { dx: i, dy: i, action: `t${i}` }, 1000 + i * 50);
      }

      buffer.set(4, { dx: 4, dy: 4, action: "t4" }, 1200);

      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(1)).toBe(true);
      expect(buffer.has(4)).toBe(true);
      expect(buffer.oldestTick).toBe(1);
    });

    it("handles wrapping around the ring buffer", () => {
      const buffer = new InputBuffer<TestInput>(4);

      for (let i = 0; i < 8; i++) {
        buffer.set(i, { dx: i, dy: i, action: `t${i}` }, 1000 + i * 50);
      }

      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(3)).toBe(false);
      expect(buffer.has(4)).toBe(true);
      expect(buffer.has(7)).toBe(true);
      expect(buffer.size).toBe(4);
    });

    it("correctly retrieves values after wrap", () => {
      const buffer = new InputBuffer<TestInput>(4);

      for (let i = 0; i < 6; i++) {
        buffer.set(i, { dx: i * 10, dy: i * 20, action: `t${i}` }, 1000 + i * 50);
      }

      expect(buffer.get(2)).toEqual({ dx: 20, dy: 40, action: "t2" });
      expect(buffer.get(5)).toEqual({ dx: 50, dy: 100, action: "t5" });
    });
  });

  describe("clear", () => {
    it("resets everything", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(5, { dx: 1, dy: 1, action: "b" }, 1250);

      buffer.clear();

      expect(buffer.size).toBe(0);
      expect(buffer.oldestTick).toBeUndefined();
      expect(buffer.newestTick).toBeUndefined();
      expect(buffer.has(0)).toBe(false);
      expect(buffer.has(5)).toBe(false);
    });
  });

  describe("edge cases", () => {
    it("handles non-sequential tick storage", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(100, { dx: 1, dy: 1, action: "a" }, 5000);
      buffer.set(50, { dx: 2, dy: 2, action: "b" }, 2500);
      buffer.set(200, { dx: 3, dy: 3, action: "c" }, 10000);

      expect(buffer.has(100)).toBe(true);
      expect(buffer.has(50)).toBe(true);
      expect(buffer.has(200)).toBe(true);
    });

    it("handles large tick numbers", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(1_000_000, { dx: 1, dy: 1, action: "big" }, 50_000_000);

      expect(buffer.has(1_000_000)).toBe(true);
      expect(buffer.get(1_000_000)!.action).toBe("big");
    });

    it("works with primitive input types", () => {
      const numBuffer = new InputBuffer<number>();

      numBuffer.set(0, 42, 1000);
      numBuffer.set(1, 100, 1050);

      expect(numBuffer.get(0)).toBe(42);
      expect(numBuffer.get(1)).toBe(100);
    });
  });

  describe("timestamp storage", () => {
    it("stores and retrieves timestamp via getEntry", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 1, dy: 2, action: "test" }, 1234.5);

      const entry = buffer.getEntry(5);
      expect(entry).toBeDefined();
      expect(entry!.tick).toBe(5);
      expect(entry!.timestamp).toBe(1234.5);
      expect(entry!.input).toEqual({ dx: 1, dy: 2, action: "test" });
    });

    it("getEntry returns undefined for missing ticks", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(5, { dx: 1, dy: 2, action: "test" }, 1000);

      expect(buffer.getEntry(0)).toBeUndefined();
      expect(buffer.getEntry(4)).toBeUndefined();
      expect(buffer.getEntry(6)).toBeUndefined();
    });

    it("getRange includes timestamps", () => {
      const buffer = new InputBuffer<TestInput>();

      buffer.set(0, { dx: 0, dy: 0, action: "a" }, 1000);
      buffer.set(1, { dx: 1, dy: 1, action: "b" }, 1050);

      const range = buffer.getRange(0, 1);

      expect(range[0].timestamp).toBe(1000);
      expect(range[1].timestamp).toBe(1050);
    });
  });
});
