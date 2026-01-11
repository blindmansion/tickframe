import { describe, it, expect } from "bun:test";
import {
  schema,
  map,
  number,
  string,
  id,
  type Id,
  type Infer,
} from "tickframe";

// =============================================================================
// Id Field Tests
// =============================================================================

// Define test schemas
const playerSchema = schema({
  x: number(),
  y: number(),
  name: string(),
});

const projectileSchema = schema({
  ownerId: id(playerSchema),
  x: number(),
  y: number(),
});

type Player = Infer<typeof playerSchema>;
type Projectile = Infer<typeof projectileSchema>;

describe("id field", () => {
  describe("type inference", () => {
    it("infers Id<T> type for the field", () => {
      // This is a compile-time test - if it compiles, the types work
      const projectile: Projectile = {
        ownerId: "player_1", // Id<Player> is assignable from string
        x: 10,
        y: 20,
      };

      // Id<T> is assignable to string
      const idStr: string = projectile.ownerId;
      expect(idStr).toBe("player_1");
    });

    it("id type is compatible with Map.get()", () => {
      const players = new Map<string, Player>([
        ["p1", { x: 0, y: 0, name: "Alice" }],
      ]);

      const projectile: Projectile = {
        ownerId: "p1" as Id<Player>,
        x: 10,
        y: 20,
      };

      // This should work because Id<T> extends string
      const owner = players.get(projectile.ownerId);
      expect(owner).toEqual({ x: 0, y: 0, name: "Alice" });
    });
  });

  describe("validation", () => {
    const idSchema = id(playerSchema);

    it("validates string values", () => {
      expect(idSchema.validate("player_123")).toBe(true);
      expect(idSchema.validate("")).toBe(true);
    });

    it("rejects non-string values", () => {
      expect(idSchema.validate(123)).toBe(false);
      expect(idSchema.validate(null)).toBe(false);
      expect(idSchema.validate(undefined)).toBe(false);
      expect(idSchema.validate({})).toBe(false);
    });
  });

  describe("assertValid", () => {
    const idSchema = id(playerSchema);

    it("passes for string values", () => {
      expect(() => idSchema.assertValid("player_123")).not.toThrow();
    });

    it("throws for non-string values", () => {
      expect(() => idSchema.assertValid(123)).toThrow("string (id)");
    });
  });

  describe("encode/decode roundtrip", () => {
    it("roundtrips id values", () => {
      const idSchema = id(playerSchema);
      const original = "player_abc_123" as Id<Player>;

      const size = idSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      idSchema.encode(original, view, buffer, 0);
      const { value: decoded, bytesRead } = idSchema.decode(view, buffer, 0);

      expect(bytesRead).toBe(size);
      expect(decoded).toBe(original);
    });

    it("roundtrips unicode id values", () => {
      const idSchema = id(playerSchema);
      const original = "プレイヤー_🎮" as Id<Player>;

      const size = idSchema.calcSize(original);
      const buffer = new Uint8Array(size);
      const view = new DataView(buffer.buffer);

      idSchema.encode(original, view, buffer, 0);
      const { value: decoded } = idSchema.decode(view, buffer, 0);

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

      // Verify ids are preserved
      expect(decoded.projectiles.get("proj1")?.ownerId).toBe("p1");
      expect(decoded.projectiles.get("proj2")?.ownerId).toBe("p2");

      // Verify id can be used to look up entity
      const proj1 = decoded.projectiles.get("proj1")!;
      const owner = decoded.players.get(proj1.ownerId);
      expect(owner?.name).toBe("Alice");
    });
  });

  describe("check() custom validator", () => {
    it("applies custom validation", () => {
      const idSchema = id(playerSchema).check(
        (idVal) => idVal.startsWith("player_"),
        "id must start with 'player_'"
      );

      expect(idSchema.validate("player_123")).toBe(true);
      expect(idSchema.validate("enemy_123")).toBe(false);
    });
  });

  describe("calcSize", () => {
    it("calculates correct size", () => {
      const idSchema = id(playerSchema);

      // Size = 4 (length prefix) + string bytes
      expect(idSchema.calcSize("abc")).toBe(4 + 3);
      expect(idSchema.calcSize("")).toBe(4 + 0);
      expect(idSchema.calcSize("player_123")).toBe(4 + 10);
    });
  });
});
