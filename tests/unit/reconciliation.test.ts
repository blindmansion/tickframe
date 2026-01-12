import { describe, it, expect } from "vitest";
import { schema, number, string, map, array } from "../../tickframe/schema";
import { reconcile } from "../../tickframe/simulation/reconciliation";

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
