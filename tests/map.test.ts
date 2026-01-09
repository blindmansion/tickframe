import { describe, it, expect } from "bun:test";
import { schema, map, number, string, boolean } from "../tickframe/schema";

// =============================================================================
// Map Field Tests
// =============================================================================

describe("map field", () => {
  describe("validation", () => {
    const valueSchema = schema({ x: number(), name: string() });
    const mapSchema = map(valueSchema);

    it("validates a Map with correct values", () => {
      const value = new Map([
        ["a", { x: 1, name: "one" }],
        ["b", { x: 2, name: "two" }],
      ]);
      expect(mapSchema.validate(value)).toBe(true);
    });

    it("rejects non-Map values", () => {
      expect(mapSchema.validate({})).toBe(false);
      expect(mapSchema.validate([])).toBe(false);
      expect(mapSchema.validate(null)).toBe(false);
      expect(mapSchema.validate(undefined)).toBe(false);
      expect(mapSchema.validate("string")).toBe(false);
    });

    it("rejects Map with invalid values", () => {
      const invalidValue = new Map([
        ["a", { x: "not a number", name: "one" }], // x should be number
      ]);
      expect(mapSchema.validate(invalidValue)).toBe(false);
    });

    it("rejects Map with missing fields in values", () => {
      const invalidValue = new Map([
        ["a", { x: 1 }], // missing 'name'
      ]);
      expect(mapSchema.validate(invalidValue)).toBe(false);
    });

    it("validates empty Map", () => {
      const emptyMap = new Map();
      expect(mapSchema.validate(emptyMap)).toBe(true);
    });
  });

  describe("assertValid", () => {
    const valueSchema = schema({ x: number() });
    const mapSchema = map(valueSchema);

    it("passes for valid Map", () => {
      const value = new Map([["a", { x: 42 }]]);
      expect(() => mapSchema.assertValid(value)).not.toThrow();
    });

    it("throws for non-Map", () => {
      expect(() => mapSchema.assertValid({})).toThrow("expected Map");
    });

    it("throws with path for invalid value", () => {
      const invalid = new Map([["key1", { x: "bad" }]]);
      expect(() => mapSchema.assertValid(invalid)).toThrow('["key1"].x');
    });
  });

  describe("encode/decode roundtrip", () => {
    it("roundtrips simple map", () => {
      const mapSchema = map(number());
      const original = new Map([
        ["a", 1],
        ["b", 2],
        ["c", 3],
      ]);

      const size = mapSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      mapSchema.encode(original, view, buffer, 0);
      const { value: decoded, bytesRead } = mapSchema.decode(view, buffer, 0);

      expect(bytesRead).toBe(size);
      expect(decoded.size).toBe(original.size);
      expect(decoded.get("a")).toBe(1);
      expect(decoded.get("b")).toBe(2);
      expect(decoded.get("c")).toBe(3);
    });

    it("roundtrips map with nested schema values", () => {
      const entitySchema = schema({
        x: number(),
        y: number(),
        active: boolean(),
      });
      const mapSchema = map(entitySchema);

      const original = new Map([
        ["e1", { x: 10, y: 20, active: true }],
        ["e2", { x: 30, y: 40, active: false }],
      ]);

      const size = mapSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      mapSchema.encode(original, view, buffer, 0);
      const { value: decoded } = mapSchema.decode(view, buffer, 0);

      expect(decoded.get("e1")).toEqual({ x: 10, y: 20, active: true });
      expect(decoded.get("e2")).toEqual({ x: 30, y: 40, active: false });
    });

    it("roundtrips empty map", () => {
      const mapSchema = map(string());
      const original = new Map<string, string>();

      const size = mapSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      mapSchema.encode(original, view, buffer, 0);
      const { value: decoded, bytesRead } = mapSchema.decode(view, buffer, 0);

      expect(bytesRead).toBe(4); // Just the count (0)
      expect(decoded.size).toBe(0);
    });

    it("roundtrips map with unicode keys", () => {
      const mapSchema = map(number());
      const original = new Map([
        ["🎮", 1],
        ["日本語", 2],
        ["émoji", 3],
      ]);

      const size = mapSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      mapSchema.encode(original, view, buffer, 0);
      const { value: decoded } = mapSchema.decode(view, buffer, 0);

      expect(decoded.get("🎮")).toBe(1);
      expect(decoded.get("日本語")).toBe(2);
      expect(decoded.get("émoji")).toBe(3);
    });
  });

  describe("deterministic encoding", () => {
    it("encodes keys in sorted order", () => {
      const mapSchema = map(number());

      // Create maps with different insertion orders
      const map1 = new Map([
        ["z", 1],
        ["a", 2],
        ["m", 3],
      ]);
      const map2 = new Map([
        ["a", 2],
        ["m", 3],
        ["z", 1],
      ]);

      const size1 = mapSchema.calcSize(map1);
      const size2 = mapSchema.calcSize(map2);
      expect(size1).toBe(size2);

      const buffer1 = new Uint8Array(size1);
      const buffer2 = new Uint8Array(size2);
      const view1 = new DataView(buffer1.buffer);
      const view2 = new DataView(buffer2.buffer);

      mapSchema.encode(map1, view1, buffer1, 0);
      mapSchema.encode(map2, view2, buffer2, 0);

      // Buffers should be identical regardless of insertion order
      expect(buffer1).toEqual(buffer2);
    });
  });

  describe("calcSize", () => {
    it("calculates correct size for map with fixed-size values", () => {
      const mapSchema = map(number()); // numbers are 8 bytes

      const value = new Map([
        ["a", 1], // key: 4 (len) + 1 (char) + value: 8 = 13
        ["bb", 2], // key: 4 (len) + 2 (chars) + value: 8 = 14
      ]);

      const size = mapSchema.calcSize(value);
      // 4 (count) + 13 + 14 = 31
      expect(size).toBe(31);
    });

    it("calculates correct size for empty map", () => {
      const mapSchema = map(number());
      const size = mapSchema.calcSize(new Map());
      expect(size).toBe(4); // Just the count
    });
  });

  describe("used in schema", () => {
    it("works as a field in a larger schema", () => {
      const playerSchema = schema({ x: number(), y: number() });
      const gameSchema = schema({
        tick: number(),
        players: map(playerSchema),
      });

      const state = {
        tick: 42,
        players: new Map([
          ["p1", { x: 10, y: 20 }],
          ["p2", { x: 30, y: 40 }],
        ]),
      };

      // Validate
      expect(gameSchema.validate(state)).toBe(true);

      // Roundtrip
      const size = gameSchema.calcSize(state);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      gameSchema.encode(state, view, buffer, 0);
      const { value: decoded } = gameSchema.decode(view, buffer, 0);

      expect(decoded.tick).toBe(42);
      expect(decoded.players.get("p1")).toEqual({ x: 10, y: 20 });
      expect(decoded.players.get("p2")).toEqual({ x: 30, y: 40 });
    });
  });

  describe("check() custom validator", () => {
    it("applies custom validation", () => {
      const mapSchema = map(number()).check(
        (m) => m.size <= 2,
        "Map must have at most 2 entries"
      );

      const valid = new Map([
        ["a", 1],
        ["b", 2],
      ]);
      const invalid = new Map([
        ["a", 1],
        ["b", 2],
        ["c", 3],
      ]);

      expect(mapSchema.validate(valid)).toBe(true);
      expect(mapSchema.validate(invalid)).toBe(false);
    });
  });
});
