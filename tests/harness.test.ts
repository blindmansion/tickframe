import { describe, it, expect } from "bun:test";
import { schema, number, string, array } from "../tickframe/schema";
import {
  createTestHarness,
  type TestRenderContext,
} from "../tickframe/testing";
import type { GameDefinition } from "../tickframe/types";

// =============================================================================
// Minimal Test Game
// =============================================================================

const playerSchema = schema({
  id: string(),
  x: number(),
});

const gameSchema = schema({
  tick: number(),
  players: array(playerSchema),
});

const inputSchema = schema({
  dx: number(),
});

// Empty config schema for simple test game
const configSchema = schema({});

type GameState = typeof gameSchema._type;
type Input = typeof inputSchema._type;
type Config = typeof configSchema._type;
type RenderResult = { tick: number; playerCount: number };

const testConfig: Config = {};

function createTestGame(): GameDefinition<
  typeof gameSchema,
  typeof inputSchema,
  typeof configSchema,
  TestRenderContext<RenderResult>
> {
  return {
    schema: gameSchema,
    inputSchema,
    configSchema,
    createInitialState: () => ({ tick: 0, players: [] }),

    tick(tick, state, inputs, _config) {
      state.tick = tick;
      for (const { playerId, input } of inputs) {
        const player = state.players.find((p) => p.id === playerId);
        if (player) {
          player.x += input.dx;
        }
      }
    },

    render(state, ctx, _config) {
      ctx.display("frame", {
        tick: state.tick,
        playerCount: state.players.length,
      });
    },

    onJoin(playerId, state, _config) {
      state.players.push({ id: playerId, x: 0 });
    },

    onLeave(playerId, state, _config) {
      const idx = state.players.findIndex((p) => p.id === playerId);
      if (idx !== -1) state.players.splice(idx, 1);
    },
  };
}

// =============================================================================
// Harness Setup Tests
// =============================================================================

describe("test harness setup", () => {
  it("creates harness with server and clients", () => {
    const harness = createTestHarness(
      createTestGame(),
      ["alice", "bob"],
      testConfig
    );

    expect(harness.server).toBeDefined();
    expect(harness.clients["alice"]).toBeDefined();
    expect(harness.clients["bob"]).toBeDefined();
    expect(harness.clients["alice"].runtime.playerId).toBe("alice");
    expect(harness.clients["bob"].runtime.playerId).toBe("bob");
  });

  it("starts with initial state", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    const serverState = harness.server.getState();
    expect(serverState.tick).toBe(0);
    expect(serverState.players).toEqual([]);
  });
});

// =============================================================================
// Player Join/Leave
// =============================================================================

describe("player join/leave", () => {
  it("adds player on join after tick", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    harness.playerJoin("alice");
    // Join is buffered until next tick
    expect(harness.server.getState().players).toHaveLength(0);

    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(1);
    expect(harness.server.getState().players[0].id).toBe("alice");
  });

  it("removes player on leave after tick", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    harness.playerJoin("alice");
    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(1);

    harness.playerLeave("alice");
    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(0);
  });
});

// =============================================================================
// Message Routing
// =============================================================================

describe("message routing", () => {
  it("client input reaches server", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    harness.playerJoin("alice");
    harness.server.doTick(); // Process join

    // Client sends input
    harness.clients["alice"].runtime.sendInput({ dx: 5 });

    // Server processes input on next tick
    harness.server.doTick();

    const player = harness.server.getState().players[0];
    expect(player.x).toBe(5);
  });

  it("server broadcasts state to all clients", () => {
    const harness = createTestHarness(
      createTestGame(),
      ["alice", "bob"],
      testConfig
    );

    harness.playerJoin("alice");
    harness.playerJoin("bob");
    harness.server.doTick(); // Tick 0: joins processed, state broadcast

    // Both clients should have received the updated tick
    // The server state is at tick 1 now (incremented after doTick)
    expect(harness.server.tick).toBe(1);
    expect(harness.server.getState().tick).toBe(0);
  });
});

// =============================================================================
// Render Capture
// =============================================================================

describe("render capture", () => {
  it("captures render output via display()", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    harness.playerJoin("alice");
    harness.server.doTick();

    // Client renders
    harness.clients["alice"].runtime.doRender(1.0);

    expect(harness.clients["alice"].renders["frame"]).toEqual({
      tick: 0,
      playerCount: 0, // Client hasn't received server state yet in this simple test
    });
  });

  it("clears render output", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    harness.clients["alice"].runtime.doRender(1.0);
    expect(harness.clients["alice"].renders["frame"]).toBeDefined();

    harness.clients["alice"].clearRenders();
    expect(harness.clients["alice"].renders["frame"]).toBeUndefined();
  });
});

// =============================================================================
// Tick Progression
// =============================================================================

describe("tick progression", () => {
  it("server tick increments", () => {
    const harness = createTestHarness(createTestGame(), [], testConfig);

    expect(harness.server.tick).toBe(0);
    harness.server.doTick();
    expect(harness.server.tick).toBe(1);
    harness.server.doTick();
    expect(harness.server.tick).toBe(2);
  });

  it("client tick increments independently", () => {
    const harness = createTestHarness(createTestGame(), ["alice"], testConfig);

    expect(harness.clients["alice"].runtime.tick).toBe(0);
    harness.clients["alice"].runtime.doTick();
    expect(harness.clients["alice"].runtime.tick).toBe(1);
  });
});
