import { describe, it, expect } from "bun:test";
import {
  schema,
  number,
  string,
  boolean,
  array,
  map,
  stateEquals,
} from "tickframe";

// =============================================================================
// Primitive Fields
// =============================================================================

describe("stateEquals", () => {
  describe("number field", () => {
    const numSchema = number();

    it("returns true for equal numbers", () => {
      expect(stateEquals(numSchema, 42, 42)).toBe(true);
      expect(stateEquals(numSchema, 0, 0)).toBe(true);
      expect(stateEquals(numSchema, -1.5, -1.5)).toBe(true);
    });

    it("returns false for different numbers", () => {
      expect(stateEquals(numSchema, 42, 43)).toBe(false);
      expect(stateEquals(numSchema, 0, 0.001)).toBe(false);
    });

    it("handles NaN equality", () => {
      // NaN should equal NaN for state comparison purposes
      expect(stateEquals(numSchema, NaN, NaN)).toBe(true);
    });

    it("handles infinity", () => {
      expect(stateEquals(numSchema, Infinity, Infinity)).toBe(true);
      expect(stateEquals(numSchema, -Infinity, -Infinity)).toBe(true);
      expect(stateEquals(numSchema, Infinity, -Infinity)).toBe(false);
    });
  });

  describe("string field", () => {
    const strSchema = string();

    it("returns true for equal strings", () => {
      expect(stateEquals(strSchema, "hello", "hello")).toBe(true);
      expect(stateEquals(strSchema, "", "")).toBe(true);
    });

    it("returns false for different strings", () => {
      expect(stateEquals(strSchema, "hello", "world")).toBe(false);
      expect(stateEquals(strSchema, "hello", "Hello")).toBe(false);
    });
  });

  describe("boolean field", () => {
    const boolSchema = boolean();

    it("returns true for equal booleans", () => {
      expect(stateEquals(boolSchema, true, true)).toBe(true);
      expect(stateEquals(boolSchema, false, false)).toBe(true);
    });

    it("returns false for different booleans", () => {
      expect(stateEquals(boolSchema, true, false)).toBe(false);
    });
  });

  // =============================================================================
  // Array Fields
  // =============================================================================

  describe("array field", () => {
    const numArraySchema = array(number());

    it("returns true for equal arrays", () => {
      expect(stateEquals(numArraySchema, [1, 2, 3], [1, 2, 3])).toBe(true);
      expect(stateEquals(numArraySchema, [], [])).toBe(true);
    });

    it("returns false for different lengths", () => {
      expect(stateEquals(numArraySchema, [1, 2], [1, 2, 3])).toBe(false);
      expect(stateEquals(numArraySchema, [1], [])).toBe(false);
    });

    it("returns false for different elements", () => {
      expect(stateEquals(numArraySchema, [1, 2, 3], [1, 2, 4])).toBe(false);
      expect(stateEquals(numArraySchema, [1, 2, 3], [3, 2, 1])).toBe(false);
    });

    it("works with nested schemas", () => {
      const pointSchema = schema({ x: number(), y: number() });
      const pointArraySchema = array(pointSchema);

      expect(
        stateEquals(
          pointArraySchema,
          [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ],
          [
            { x: 1, y: 2 },
            { x: 3, y: 4 },
          ]
        )
      ).toBe(true);

      expect(
        stateEquals(pointArraySchema, [{ x: 1, y: 2 }], [{ x: 1, y: 3 }])
      ).toBe(false);
    });
  });

  // =============================================================================
  // Map Fields
  // =============================================================================

  describe("map field", () => {
    const numMapSchema = map(number());

    it("returns true for equal maps", () => {
      const a = new Map([
        ["x", 1],
        ["y", 2],
      ]);
      const b = new Map([
        ["x", 1],
        ["y", 2],
      ]);
      expect(stateEquals(numMapSchema, a, b)).toBe(true);
    });

    it("returns true for empty maps", () => {
      expect(stateEquals(numMapSchema, new Map(), new Map())).toBe(true);
    });

    it("returns false for different sizes", () => {
      const a = new Map([["x", 1]]);
      const b = new Map([
        ["x", 1],
        ["y", 2],
      ]);
      expect(stateEquals(numMapSchema, a, b)).toBe(false);
    });

    it("returns false for different keys", () => {
      const a = new Map([["x", 1]]);
      const b = new Map([["y", 1]]);
      expect(stateEquals(numMapSchema, a, b)).toBe(false);
    });

    it("returns false for different values", () => {
      const a = new Map([["x", 1]]);
      const b = new Map([["x", 2]]);
      expect(stateEquals(numMapSchema, a, b)).toBe(false);
    });

    it("works with nested schemas", () => {
      const playerSchema = schema({ x: number(), health: number() });
      const playersMapSchema = map(playerSchema);

      const a = new Map([
        ["alice", { x: 10, health: 100 }],
        ["bob", { x: 20, health: 50 }],
      ]);
      const b = new Map([
        ["alice", { x: 10, health: 100 }],
        ["bob", { x: 20, health: 50 }],
      ]);
      const c = new Map([
        ["alice", { x: 10, health: 100 }],
        ["bob", { x: 20, health: 49 }], // Different health
      ]);

      expect(stateEquals(playersMapSchema, a, b)).toBe(true);
      expect(stateEquals(playersMapSchema, a, c)).toBe(false);
    });
  });

  // =============================================================================
  // Schema (Object) Fields
  // =============================================================================

  describe("schema (object) field", () => {
    const pointSchema = schema({
      x: number(),
      y: number(),
    });

    it("returns true for equal objects", () => {
      expect(stateEquals(pointSchema, { x: 1, y: 2 }, { x: 1, y: 2 })).toBe(
        true
      );
    });

    it("returns false for different field values", () => {
      expect(stateEquals(pointSchema, { x: 1, y: 2 }, { x: 1, y: 3 })).toBe(
        false
      );
    });

    it("works with nested schemas", () => {
      const rectSchema = schema({
        topLeft: schema({ x: number(), y: number() }),
        bottomRight: schema({ x: number(), y: number() }),
      });

      const a = { topLeft: { x: 0, y: 0 }, bottomRight: { x: 10, y: 10 } };
      const b = { topLeft: { x: 0, y: 0 }, bottomRight: { x: 10, y: 10 } };
      const c = { topLeft: { x: 0, y: 0 }, bottomRight: { x: 10, y: 11 } };

      expect(stateEquals(rectSchema, a, b)).toBe(true);
      expect(stateEquals(rectSchema, a, c)).toBe(false);
    });
  });

  // =============================================================================
  // Complex Game State
  // =============================================================================

  describe("complex game state", () => {
    const playerSchema = schema({
      x: number(),
      y: number(),
      health: number(),
      name: string(),
      alive: boolean(),
    });

    const gameStateSchema = schema({
      tick: number(),
      players: map(playerSchema),
      scores: array(number()),
    });

    it("returns true for identical game states", () => {
      const state1 = {
        tick: 42,
        players: new Map([
          ["alice", { x: 10, y: 20, health: 100, name: "Alice", alive: true }],
          ["bob", { x: 30, y: 40, health: 75, name: "Bob", alive: true }],
        ]),
        scores: [100, 200, 300],
      };

      const state2 = {
        tick: 42,
        players: new Map([
          ["alice", { x: 10, y: 20, health: 100, name: "Alice", alive: true }],
          ["bob", { x: 30, y: 40, health: 75, name: "Bob", alive: true }],
        ]),
        scores: [100, 200, 300],
      };

      expect(stateEquals(gameStateSchema, state1, state2)).toBe(true);
    });

    it("detects difference in nested map value", () => {
      const state1 = {
        tick: 42,
        players: new Map([
          ["alice", { x: 10, y: 20, health: 100, name: "Alice", alive: true }],
        ]),
        scores: [],
      };

      const state2 = {
        tick: 42,
        players: new Map([
          ["alice", { x: 11, y: 20, health: 100, name: "Alice", alive: true }], // x changed
        ]),
        scores: [],
      };

      expect(stateEquals(gameStateSchema, state1, state2)).toBe(false);
    });

    it("detects difference in tick", () => {
      const state1 = {
        tick: 42,
        players: new Map(),
        scores: [],
      };

      const state2 = {
        tick: 43,
        players: new Map(),
        scores: [],
      };

      expect(stateEquals(gameStateSchema, state1, state2)).toBe(false);
    });
  });

  // =============================================================================
  // Same Reference Optimization
  // =============================================================================

  describe("same reference optimization", () => {
    const gameSchema = schema({
      value: number(),
      data: array(number()),
    });

    it("returns true immediately for same reference", () => {
      const state = { value: 42, data: [1, 2, 3] };
      expect(stateEquals(gameSchema, state, state)).toBe(true);
    });
  });
});
