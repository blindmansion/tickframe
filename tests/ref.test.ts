import { describe, it, expect } from "bun:test";
import {
  schema,
  map,
  number,
  string,
  ref,
  type Ref,
  type Infer,
} from "../tickframe/schema";

// =============================================================================
// Ref Field Tests
// =============================================================================

// Define test schemas
const playerSchema = schema({
  x: number(),
  y: number(),
  name: string(),
});

const projectileSchema = schema({
  ownerId: ref(playerSchema),
  x: number(),
  y: number(),
});

type Player = Infer<typeof playerSchema>;
type Projectile = Infer<typeof projectileSchema>;

describe("ref field", () => {
  describe("type inference", () => {
    it("infers Ref<T> type for the field", () => {
      // This is a compile-time test - if it compiles, the types work
      const projectile: Projectile = {
        ownerId: "player_1", // Ref<Player> is assignable from string
        x: 10,
        y: 20,
      };

      // Ref<T> is assignable to string
      const id: string = projectile.ownerId;
      expect(id).toBe("player_1");
    });

    it("ref type is compatible with Map.get()", () => {
      const players = new Map<string, Player>([
        ["p1", { x: 0, y: 0, name: "Alice" }],
      ]);

      const projectile: Projectile = {
        ownerId: "p1" as Ref<Player>,
        x: 10,
        y: 20,
      };

      // This should work because Ref<T> extends string
      const owner = players.get(projectile.ownerId);
      expect(owner).toEqual({ x: 0, y: 0, name: "Alice" });
    });
  });

  describe("validation", () => {
    const refSchema = ref(playerSchema);

    it("validates string values", () => {
      expect(refSchema.validate("player_123")).toBe(true);
      expect(refSchema.validate("")).toBe(true);
    });

    it("rejects non-string values", () => {
      expect(refSchema.validate(123)).toBe(false);
      expect(refSchema.validate(null)).toBe(false);
      expect(refSchema.validate(undefined)).toBe(false);
      expect(refSchema.validate({})).toBe(false);
    });
  });

  describe("assertValid", () => {
    const refSchema = ref(playerSchema);

    it("passes for string values", () => {
      expect(() => refSchema.assertValid("player_123")).not.toThrow();
    });

    it("throws for non-string values", () => {
      expect(() => refSchema.assertValid(123)).toThrow("string (ref)");
    });
  });

  describe("encode/decode roundtrip", () => {
    it("roundtrips ref values", () => {
      const refSchema = ref(playerSchema);
      const original = "player_abc_123" as Ref<Player>;

      const size = refSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      refSchema.encode(original, view, buffer, 0);
      const { value: decoded, bytesRead } = refSchema.decode(view, buffer, 0);

      expect(bytesRead).toBe(size);
      expect(decoded).toBe(original);
    });

    it("roundtrips unicode ref values", () => {
      const refSchema = ref(playerSchema);
      const original = "プレイヤー_🎮" as Ref<Player>;

      const size = refSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      refSchema.encode(original, view, buffer, 0);
      const { value: decoded } = refSchema.decode(view, buffer, 0);

      expect(decoded).toBe(original);
    });
  });

  describe("used in schema", () => {
    it("works as a field in a schema", () => {
      const projectile: Projectile = {
        ownerId: "player_1",
        x: 100,
        y: 200,
      };

      expect(projectileSchema.validate(projectile)).toBe(true);

      // Roundtrip
      const size = projectileSchema.calcSize(projectile);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      projectileSchema.encode(projectile, view, buffer, 0);
      const { value: decoded } = projectileSchema.decode(view, buffer, 0);

      expect(decoded.ownerId).toBe("player_1");
      expect(decoded.x).toBe(100);
      expect(decoded.y).toBe(200);
    });

    it("works with map() for entity collections", () => {
      const gameSchema = schema({
        players: map(playerSchema),
        projectiles: map(projectileSchema),
      });

      const state = {
        players: new Map([
          ["p1", { x: 0, y: 0, name: "Alice" }],
          ["p2", { x: 10, y: 10, name: "Bob" }],
        ]),
        projectiles: new Map([
          ["proj1", { ownerId: "p1", x: 50, y: 50 }],
          ["proj2", { ownerId: "p2", x: 60, y: 60 }],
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

      // Verify refs are preserved
      expect(decoded.projectiles.get("proj1")?.ownerId).toBe("p1");
      expect(decoded.projectiles.get("proj2")?.ownerId).toBe("p2");

      // Verify ref can be used to look up entity
      const proj1 = decoded.projectiles.get("proj1")!;
      const owner = decoded.players.get(proj1.ownerId);
      expect(owner?.name).toBe("Alice");
    });
  });

  describe("check() custom validator", () => {
    it("applies custom validation", () => {
      const refSchema = ref(playerSchema).check(
        (id) => id.startsWith("player_"),
        "ref must start with 'player_'"
      );

      expect(refSchema.validate("player_123")).toBe(true);
      expect(refSchema.validate("enemy_123")).toBe(false);
    });
  });

  describe("calcSize", () => {
    it("calculates correct size", () => {
      const refSchema = ref(playerSchema);

      // Size = 4 (length prefix) + string bytes
      expect(refSchema.calcSize("abc")).toBe(4 + 3);
      expect(refSchema.calcSize("")).toBe(4 + 0);
      expect(refSchema.calcSize("player_123")).toBe(4 + 10);
    });
  });
});
