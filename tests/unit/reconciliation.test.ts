import { describe, it, expect } from "vitest";
import { schema, number, string, map, array } from "../../tickframe/schema";
import { reconcile, restoreNonOwned } from "../../tickframe/simulation/reconciliation";

describe("reconcile", () => {
  describe("basic fields", () => {
    it("uses server value for all fields", () => {
      const testSchema = schema({
        x: number(),
        y: number(),
      });

      const result = reconcile({
        schema: testSchema,
        serverState: { x: 100, y: 200 },
        context: { playerId: "player-1" },
      });

      expect(result.state).toEqual({ x: 100, y: 200 });
    });

    it("uses server value for clientAuth fields (resimulation will restore local values)", () => {
      // clientAuth is a TypeScript constraint for TickFn, not a runtime reconciliation concern.
      // Resimulation will apply local inputs which set clientAuth fields correctly.
      const testSchema = schema({
        x: number().clientAuth(),
        y: number().clientAuth(),
        health: number(),
      });

      const result = reconcile({
        schema: testSchema,
        serverState: { x: 100, y: 200, health: 50 },
        context: { playerId: "player-1" },
      });

      // All fields come from server - resimulation handles clientAuth restoration
      expect(result.state).toEqual({ x: 100, y: 200, health: 50 });
    });
  });

  describe("map with predict() - keys are owners", () => {
    it("uses server value for all map entries (owned and non-owned)", () => {
      const playerSchema = schema({
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      const serverState = {
        players: new Map([
          ["player-1", { x: 100, y: 100 }],
          ["player-2", { x: 200, y: 200 }],
        ]),
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // Both entries use server values - owned entry will be resimulated
      expect(result.state.players.get("player-1")).toEqual({ x: 100, y: 100 });
      expect(result.state.players.get("player-2")).toEqual({ x: 200, y: 200 });
    });

    it("uses server values for clientAuth fields in predicted map entries", () => {
      // clientAuth fields are restored during resimulation via applyInput
      const playerSchema = schema({
        x: number().clientAuth(),
        y: number().clientAuth(),
        health: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      const serverState = {
        players: new Map([
          ["player-1", { x: 100, y: 100, health: 50 }],
          ["player-2", { x: 200, y: 200, health: 75 }],
        ]),
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // All fields from server - resimulation will apply inputs to restore clientAuth
      expect(result.state.players.get("player-1")).toEqual({
        x: 100,
        y: 100,
        health: 50,
      });

      expect(result.state.players.get("player-2")).toEqual({
        x: 200,
        y: 200,
        health: 75,
      });
    });
  });

  describe("map with predict('field') - values have owner field", () => {
    it("uses server values for all entries", () => {
      const projectileSchema = schema({
        ownerId: string(),
        x: number(),
        damage: number(),
      });

      const gameSchema = schema({
        projectiles: map(projectileSchema).predict("ownerId"),
      });

      const serverState = {
        projectiles: new Map([
          ["proj-1", { ownerId: "player-1", x: 100, damage: 10 }],
          ["proj-2", { ownerId: "player-2", x: 200, damage: 20 }],
        ]),
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // All entries use server values
      expect(result.state.projectiles.get("proj-1")).toEqual({
        ownerId: "player-1",
        x: 100,
        damage: 10,
      });

      expect(result.state.projectiles.get("proj-2")).toEqual({
        ownerId: "player-2",
        x: 200,
        damage: 20,
      });
    });
  });

  describe("array with predict('field')", () => {
    it("uses server values for all items", () => {
      const bulletSchema = schema({
        ownerId: string(),
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        bullets: array(bulletSchema).predict("ownerId"),
      });

      const serverState = {
        bullets: [
          { ownerId: "player-1", x: 100, y: 100 },
          { ownerId: "player-2", x: 200, y: 200 },
        ],
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // All items use server values
      expect(result.state.bullets[0]).toEqual({
        ownerId: "player-1",
        x: 100,
        y: 100,
      });

      expect(result.state.bullets[1]).toEqual({
        ownerId: "player-2",
        x: 200,
        y: 200,
      });
    });
  });

  describe("schema with predict('field')", () => {
    it("uses server values for all fields (including clientAuth)", () => {
      const projectileSchema = schema({
        ownerId: string(),
        x: number().clientAuth(),
        y: number(),
      }).predict("ownerId");

      const gameSchema = schema({
        projectile: projectileSchema,
      });

      const serverState = {
        projectile: { ownerId: "player-1", x: 100, y: 100 },
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // All fields from server - resimulation handles clientAuth
      expect(result.state.projectile).toEqual({
        ownerId: "player-1",
        x: 100,
        y: 100,
      });
    });

    it("uses server values for non-owned objects", () => {
      const projectileSchema = schema({
        ownerId: string(),
        x: number().clientAuth(),
        y: number(),
      }).predict("ownerId");

      const gameSchema = schema({
        projectile: projectileSchema,
      });

      const serverState = {
        projectile: { ownerId: "player-2", x: 100, y: 100 },
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // Not owned - all values from server
      expect(result.state.projectile).toEqual({
        ownerId: "player-2",
        x: 100,
        y: 100,
      });
    });
  });

  describe("edge cases", () => {
    it("handles empty maps", () => {
      const playerSchema = schema({
        x: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      const serverState = {
        players: new Map<string, { x: number }>(),
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      expect(result.state.players.size).toBe(0);
    });

    it("handles empty arrays", () => {
      const bulletSchema = schema({
        ownerId: string(),
        x: number(),
      });

      const gameSchema = schema({
        bullets: array(bulletSchema).predict("ownerId"),
      });

      const serverState = {
        bullets: [] as Array<{ ownerId: string; x: number }>,
      };

      const result = reconcile({
        schema: gameSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      expect(result.state.bullets).toEqual([]);
    });

    it("produces a new state object (not mutating inputs)", () => {
      const testSchema = schema({
        x: number(),
        y: number(),
      });

      const serverState = { x: 100, y: 200 };

      const result = reconcile({
        schema: testSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // Result should be a new object
      expect(result.state).not.toBe(serverState);

      // Original state should be unchanged
      expect(serverState).toEqual({ x: 100, y: 200 });
    });

    it("deeply clones nested objects", () => {
      const nestedSchema = schema({
        pos: schema({
          x: number(),
          y: number(),
        }),
      });

      const serverState = {
        pos: { x: 100, y: 200 },
      };

      const result = reconcile({
        schema: nestedSchema,
        serverState,
        context: { playerId: "player-1" },
      });

      // Nested object should be a new reference
      expect(result.state.pos).not.toBe(serverState.pos);
      expect(result.state.pos).toEqual({ x: 100, y: 200 });
    });
  });
});

describe("restoreNonOwned", () => {
  describe("map with predict() - keys are owners", () => {
    it("restores non-owned entries to server state", () => {
      const playerSchema = schema({
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      // Target state: after prediction ran (owned player moved, non-owned drifted)
      const target = {
        players: new Map([
          ["player-1", { x: 150, y: 150 }], // Owned - predicted correctly
          ["player-2", { x: 250, y: 250 }], // Non-owned - drifted wrong
        ]),
      };

      // Source state: server's authoritative values
      const source = {
        players: new Map([
          ["player-1", { x: 100, y: 100 }],
          ["player-2", { x: 200, y: 200 }],
        ]),
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      // Owned entry keeps predicted value
      expect(target.players.get("player-1")).toEqual({ x: 150, y: 150 });

      // Non-owned entry restored to server value
      expect(target.players.get("player-2")).toEqual({ x: 200, y: 200 });
    });

    it("removes entries that don't exist in source", () => {
      const playerSchema = schema({
        x: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      const target = {
        players: new Map([
          ["player-1", { x: 100 }],
          ["player-2", { x: 200 }],
          ["player-3", { x: 300 }], // Doesn't exist in source
        ]),
      };

      const source = {
        players: new Map([
          ["player-1", { x: 100 }],
          ["player-2", { x: 200 }],
        ]),
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      expect(target.players.has("player-3")).toBe(false);
      expect(target.players.size).toBe(2);
    });

    it("preserves owned object with nested non-owned fields (edge case)", () => {
      // Note: In our current model, ownership cascades down.
      // All fields within an owned object are considered owned.
      const playerSchema = schema({
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        players: map(playerSchema).predict(),
      });

      const target = {
        players: new Map([
          ["player-1", { x: 150, y: 160 }],
        ]),
      };

      const source = {
        players: new Map([
          ["player-1", { x: 100, y: 100 }],
        ]),
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      // Owned player keeps all predicted values
      expect(target.players.get("player-1")).toEqual({ x: 150, y: 160 });
    });
  });

  describe("map with predict('field') - values have owner field", () => {
    it("restores non-owned entries to server state", () => {
      const projectileSchema = schema({
        ownerId: string(),
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        projectiles: map(projectileSchema).predict("ownerId"),
      });

      const target = {
        projectiles: new Map([
          ["proj-1", { ownerId: "player-1", x: 150, y: 150 }], // Owned
          ["proj-2", { ownerId: "player-2", x: 250, y: 250 }], // Non-owned
        ]),
      };

      const source = {
        projectiles: new Map([
          ["proj-1", { ownerId: "player-1", x: 100, y: 100 }],
          ["proj-2", { ownerId: "player-2", x: 200, y: 200 }],
        ]),
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      // Owned projectile keeps predicted values
      expect(target.projectiles.get("proj-1")).toEqual({
        ownerId: "player-1",
        x: 150,
        y: 150,
      });

      // Non-owned projectile restored to server values
      expect(target.projectiles.get("proj-2")).toEqual({
        ownerId: "player-2",
        x: 200,
        y: 200,
      });
    });
  });

  describe("array with predict('field')", () => {
    it("restores non-owned items to server state", () => {
      const bulletSchema = schema({
        ownerId: string(),
        x: number(),
        y: number(),
      });

      const gameSchema = schema({
        bullets: array(bulletSchema).predict("ownerId"),
      });

      const target = {
        bullets: [
          { ownerId: "player-1", x: 150, y: 150 }, // Owned
          { ownerId: "player-2", x: 250, y: 250 }, // Non-owned
        ],
      };

      const source = {
        bullets: [
          { ownerId: "player-1", x: 100, y: 100 },
          { ownerId: "player-2", x: 200, y: 200 },
        ],
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      // Owned item keeps predicted values
      expect(target.bullets[0]).toEqual({
        ownerId: "player-1",
        x: 150,
        y: 150,
      });

      // Non-owned item restored to server values
      expect(target.bullets[1]).toEqual({
        ownerId: "player-2",
        x: 200,
        y: 200,
      });
    });

    it("resizes array to match source length", () => {
      const bulletSchema = schema({
        ownerId: string(),
        x: number(),
      });

      const gameSchema = schema({
        bullets: array(bulletSchema).predict("ownerId"),
      });

      // Target has extra items
      const target = {
        bullets: [
          { ownerId: "player-1", x: 100 },
          { ownerId: "player-2", x: 200 },
          { ownerId: "player-1", x: 300 }, // Extra
        ],
      };

      const source = {
        bullets: [
          { ownerId: "player-1", x: 100 },
          { ownerId: "player-2", x: 200 },
        ],
      };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      expect(target.bullets.length).toBe(2);
    });
  });

  describe("schema with predict('field')", () => {
    it("restores non-owned object fields to server state", () => {
      const projectileSchema = schema({
        ownerId: string(),
        x: number(),
        y: number(),
      }).predict("ownerId");

      const gameSchema = schema({
        projectile: projectileSchema,
      });

      // Owned object (player-1 is the owner)
      const target1 = {
        projectile: { ownerId: "player-1", x: 150, y: 150 },
      };

      const source1 = {
        projectile: { ownerId: "player-1", x: 100, y: 100 },
      };

      restoreNonOwned({
        schema: gameSchema,
        target: target1,
        source: source1,
        playerId: "player-1",
      });

      // Owned - keeps predicted values
      expect(target1.projectile).toEqual({
        ownerId: "player-1",
        x: 150,
        y: 150,
      });

      // Non-owned object (player-2 is the owner)
      const target2 = {
        projectile: { ownerId: "player-2", x: 150, y: 150 },
      };

      const source2 = {
        projectile: { ownerId: "player-2", x: 100, y: 100 },
      };

      restoreNonOwned({
        schema: gameSchema,
        target: target2,
        source: source2,
        playerId: "player-1",
      });

      // Non-owned - restored to server values
      expect(target2.projectile).toEqual({
        ownerId: "player-2",
        x: 100,
        y: 100,
      });
    });
  });

  describe("primitive fields without ownership context", () => {
    it("restores all primitive fields when not in owned context", () => {
      const gameSchema = schema({
        score: number(),
        time: number(),
      });

      const target = { score: 150, time: 200 };
      const source = { score: 100, time: 100 };

      restoreNonOwned({
        schema: gameSchema,
        target,
        source,
        playerId: "player-1",
      });

      // No ownership context - all fields restored
      expect(target).toEqual({ score: 100, time: 100 });
    });
  });
});
