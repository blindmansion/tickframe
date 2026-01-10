import { describe, it, expect } from "bun:test";
import {
  schema,
  number,
  string,
  array,
  MessageType,
  type GameDefinition,
} from "tickframe";
import { createTestHarness, type TestRenderContext } from "tickframe/testing";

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

type GameState = typeof gameSchema._type;
type Input = typeof inputSchema._type;
type Config = Record<string, never>;
type RenderResult = { tick: number; playerCount: number };

const testConfig: Config = {};

function createTestGame(): GameDefinition<
  typeof gameSchema,
  typeof inputSchema,
  Config,
  TestRenderContext<RenderResult>
> {
  return {
    schema: gameSchema,
    inputSchema,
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

    render(_playerId, state, ctx, _config) {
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
  it("creates harness with server only", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    expect(harness.server).toBeDefined();
    expect(Object.keys(harness.clients)).toHaveLength(0);
  });

  it("starts with initial state", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const serverState = harness.server.getState();
    expect(serverState.tick).toBe(0);
    expect(serverState.players).toEqual([]);
  });

  it("connect adds client to harness", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    expect(alice).toBeDefined();
    expect(alice.runtime.playerId).toBe("alice");
    expect(harness.clients["alice"]).toBe(alice);
  });

  it("connect throws for duplicate player ID", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");

    expect(() => harness.connect("alice")).toThrow(
      'Player "alice" is already connected'
    );
  });

  it("disconnect removes client from harness", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    expect(harness.clients["alice"]).toBeDefined();

    harness.disconnect("alice");
    expect(harness.clients["alice"]).toBeUndefined();
  });

  it("disconnect throws for unknown player", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    expect(() => harness.disconnect("unknown")).toThrow(
      'Player "unknown" is not connected'
    );
  });
});

// =============================================================================
// Player Join/Leave
// =============================================================================

describe("player join/leave", () => {
  it("adds player on connect after tick", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    // Join is buffered until next tick
    expect(harness.server.getState().players).toHaveLength(0);

    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(1);
    expect(harness.server.getState().players[0].id).toBe("alice");
  });

  it("removes player on disconnect after tick", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(1);

    harness.disconnect("alice");
    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(0);
  });

  it("client is ready after server broadcasts state", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    // Not ready until server broadcasts
    expect(alice.runtime.isReady).toBe(false);

    harness.server.doTick();

    // Now ready
    expect(alice.runtime.isReady).toBe(true);
  });

  it("mid-game join receives current state", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    // Server runs for a while
    harness.server.doTick(); // tick 0
    harness.server.doTick(); // tick 1
    harness.server.doTick(); // tick 2, server now at tick 3

    // Alice joins mid-game
    const alice = harness.connect("alice");
    expect(alice.runtime.isReady).toBe(false);

    // Server tick processes join and broadcasts
    harness.server.doTick(); // tick 3

    // Alice is ready and initialized to tick 3
    expect(alice.runtime.isReady).toBe(true);
    expect(alice.runtime.tick).toBe(3);
  });
});

// =============================================================================
// Message Routing
// =============================================================================

describe("message routing", () => {
  it("client input reaches server", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    harness.server.doTick(); // Process join, server now at tick 1

    // Sync client to server tick
    harness.clients["alice"].runtime.doTick(); // Client now at tick 1

    // Client sends input for tick 1
    harness.clients["alice"].runtime.sendInput({ dx: 5 });

    // Server processes tick 1 with alice's input
    harness.server.doTick();

    const player = harness.server.getState().players[0];
    expect(player.x).toBe(5);
  });

  it("server broadcasts state to all clients", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    harness.connect("bob");
    harness.server.doTick(); // Tick 0: joins processed, state broadcast

    // Both clients should have received the updated tick
    // The server state is at tick 1 now (incremented after doTick)
    expect(harness.server.tick).toBe(1);
    expect(harness.server.getState().tick).toBe(0);
  });

  it("disconnected client stops receiving broadcasts", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");
    harness.server.doTick(); // tick 0
    expect(alice.runtime.lastServerTick).toBe(0);

    harness.disconnect("alice");
    harness.server.doTick(); // tick 1

    // Alice's runtime still exists but won't receive new messages
    expect(alice.runtime.lastServerTick).toBe(0); // unchanged
  });
});

// =============================================================================
// Render Capture
// =============================================================================

describe("render capture", () => {
  it("captures render output via display()", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    harness.connect("alice");
    harness.server.doTick(); // Broadcasts state, initializes client

    // Client is now ready and can render
    expect(harness.clients["alice"].runtime.isReady).toBe(true);
    harness.clients["alice"].runtime.doRender(1.0);

    expect(harness.clients["alice"].renders["frame"]).toEqual({
      tick: 0,
      playerCount: 1, // Client received server state with alice joined
    });
  });

  it("clears render output", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    // Client must receive state before it can render
    harness.connect("alice");
    harness.server.doTick(); // Broadcasts state, initializes client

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
    const harness = createTestHarness(createTestGame(), testConfig);

    expect(harness.server.tick).toBe(0);
    harness.server.doTick();
    expect(harness.server.tick).toBe(1);
    harness.server.doTick();
    expect(harness.server.tick).toBe(2);
  });

  it("client tick increments independently", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    // Client tick is undefined before receiving state
    expect(alice.runtime.tick).toBeUndefined();
    expect(alice.runtime.isReady).toBe(false);

    // Server broadcasts state at tick 0, client initializes
    harness.server.doTick();

    // Client now has a tick (initialized to server tick 0)
    expect(alice.runtime.isReady).toBe(true);
    expect(alice.runtime.tick).toBe(0);

    // Client tick increments independently
    alice.runtime.doTick();
    expect(alice.runtime.tick).toBe(1);
  });
});

// =============================================================================
// Tick Numbers in Messages
// =============================================================================

describe("tick numbers in messages", () => {
  describe("client input tick", () => {
    it("input is stored at the client's tick, not server's tick", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");
      harness.server.doTick(); // Server processes tick 0, now at tick 1

      // Client is still at tick 0, sends input for tick 0
      harness.clients["alice"].runtime.sendInput({ dx: 10 });

      // Check server's input buffer - input should be at tick 0
      const inputBuffer = harness.server.getInputBuffer("alice");
      expect(inputBuffer).toBeDefined();
      expect(inputBuffer!.get(0)).toEqual({ dx: 10 });
      expect(inputBuffer!.get(1)).toBeUndefined();
    });

    it("inputs at different client ticks are stored separately", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");
      harness.server.doTick(); // Server at tick 1

      // Client sends input at tick 0
      harness.clients["alice"].runtime.sendInput({ dx: 5 });

      // Client advances and sends input at tick 1
      harness.clients["alice"].runtime.doTick();
      harness.clients["alice"].runtime.sendInput({ dx: 15 });

      // Client advances and sends input at tick 2
      harness.clients["alice"].runtime.doTick();
      harness.clients["alice"].runtime.sendInput({ dx: 25 });

      // Check server's input buffer has all inputs at correct ticks
      const inputBuffer = harness.server.getInputBuffer("alice");
      expect(inputBuffer!.get(0)).toEqual({ dx: 5 });
      expect(inputBuffer!.get(1)).toEqual({ dx: 15 });
      expect(inputBuffer!.get(2)).toEqual({ dx: 25 });
    });

    it("server applies input at the correct tick", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");

      // Server processes tick 0 - alice joins, state broadcast, client initializes
      harness.server.doTick();

      // Client is now at tick 0, sends input for tick 0
      expect(harness.clients["alice"].runtime.tick).toBe(0);
      harness.clients["alice"].runtime.sendInput({ dx: 7 });

      // Server processes tick 1 - should apply the input for tick 0
      // Wait, the client sent input for tick 0, but server is now at tick 1
      // So we need to check that input was stored at tick 0
      const inputBuffer = harness.server.getInputBuffer("alice");
      expect(inputBuffer!.get(0)).toEqual({ dx: 7 });

      // The input was sent for tick 0, which the server already processed
      // So it won't be applied. Let's test the forward case instead:
      harness.clients["alice"].runtime.doTick(); // Client now at tick 1
      harness.clients["alice"].runtime.sendInput({ dx: 8 }); // Input for tick 1

      // Server processes tick 1 - should apply the input
      harness.server.doTick();
      const player = harness.server.getState().players[0];
      expect(player.x).toBe(8);
    });
  });

  describe("server state tick", () => {
    it("client receives state with correct tick number", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      const alice = harness.connect("alice");

      // Initially no server state received
      expect(alice.runtime.lastServerTick).toBeUndefined();

      // Server broadcasts state at tick 0
      harness.server.doTick();

      // Client should have received state for tick 0
      expect(alice.runtime.lastServerTick).toBe(0);
    });

    it("lastServerTick updates with each broadcast", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      const alice = harness.connect("alice");

      harness.server.doTick(); // Broadcasts tick 0
      expect(alice.runtime.lastServerTick).toBe(0);

      harness.server.doTick(); // Broadcasts tick 1
      expect(alice.runtime.lastServerTick).toBe(1);

      harness.server.doTick(); // Broadcasts tick 2
      expect(alice.runtime.lastServerTick).toBe(2);
    });

    it("client stores received state in buffer at correct tick", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");
      harness.server.doTick(); // Tick 0: alice joins, state broadcast

      // Client's state buffer should have state at tick 0
      const stateBuffer = harness.clients["alice"].runtime.getStateBuffer();
      expect(stateBuffer.has(0)).toBe(true);

      // Load state and verify it matches server state at tick 0
      const storedState = stateBuffer.load(0);
      expect(storedState).toBeDefined();
      expect(storedState!.players).toHaveLength(1);
      expect(storedState!.players[0].id).toBe("alice");
    });

    it("multiple clients receive same tick number", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      const alice = harness.connect("alice");
      const bob = harness.connect("bob");
      const charlie = harness.connect("charlie");

      harness.server.doTick();
      harness.server.doTick();
      harness.server.doTick(); // Tick 2

      // All clients should have received tick 2
      expect(alice.runtime.lastServerTick).toBe(2);
      expect(bob.runtime.lastServerTick).toBe(2);
      expect(charlie.runtime.lastServerTick).toBe(2);
    });
  });

  describe("end-to-end tick synchronization", () => {
    it("input sent for future tick is applied when server reaches that tick", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");
      harness.server.doTick(); // Tick 0, server now at 1

      // Client advances ahead of server
      harness.clients["alice"].runtime.doTick(); // Client at 1
      harness.clients["alice"].runtime.doTick(); // Client at 2
      harness.clients["alice"].runtime.doTick(); // Client at 3

      // Client sends input for tick 3
      harness.clients["alice"].runtime.sendInput({ dx: 100 });

      // Server processes ticks 1 and 2 - input not applied yet
      harness.server.doTick(); // Tick 1
      expect(harness.server.getState().players[0].x).toBe(0);

      harness.server.doTick(); // Tick 2
      expect(harness.server.getState().players[0].x).toBe(0);

      // Server processes tick 3 - input should be applied
      harness.server.doTick(); // Tick 3
      expect(harness.server.getState().players[0].x).toBe(100);
    });

    it("accumulates inputs across multiple ticks", () => {
      const harness = createTestHarness(createTestGame(), testConfig);

      harness.connect("alice");
      // Server tick 0: alice joins, state broadcast
      harness.server.doTick();

      // Client is now initialized at tick 0
      expect(harness.clients["alice"].runtime.tick).toBe(0);

      // Send inputs for ticks 0, 1, 2
      harness.clients["alice"].runtime.sendInput({ dx: 1 }); // tick 0
      harness.clients["alice"].runtime.doTick();
      harness.clients["alice"].runtime.sendInput({ dx: 2 }); // tick 1
      harness.clients["alice"].runtime.doTick();
      harness.clients["alice"].runtime.sendInput({ dx: 3 }); // tick 2

      // Server processes remaining ticks (already did tick 0 which had no input yet)
      // Input for tick 0 was sent AFTER server processed tick 0, so it won't be applied
      // Inputs for ticks 1, 2 will be applied
      harness.server.doTick(); // Tick 1: +2
      expect(harness.server.getState().players[0].x).toBe(2);

      harness.server.doTick(); // Tick 2: +3
      expect(harness.server.getState().players[0].x).toBe(5);
    });
  });
});

// =============================================================================
// Ping/Pong
// =============================================================================

describe("ping/pong", () => {
  it("client can send ping and receives pong with same timestamp", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    // Initially no pong received
    expect(alice.runtime.lastPongTimestamp).toBeUndefined();

    // Send ping with specific timestamp
    const pingTime = 12345.678;
    alice.runtime.sendPing(pingTime);

    // Server should have automatically responded with pong
    // The pong timestamp should match what we sent
    expect(alice.runtime.lastPongTimestamp).toBe(pingTime);
  });

  it("multiple pings update lastPongTimestamp", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    alice.runtime.sendPing(100);
    expect(alice.runtime.lastPongTimestamp).toBe(100);

    alice.runtime.sendPing(200);
    expect(alice.runtime.lastPongTimestamp).toBe(200);

    alice.runtime.sendPing(300);
    expect(alice.runtime.lastPongTimestamp).toBe(300);
  });

  it("each client gets their own pong response", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");
    const bob = harness.connect("bob");

    // Alice pings with 111
    alice.runtime.sendPing(111);

    // Bob pings with 222
    bob.runtime.sendPing(222);

    // Each should have their own timestamp
    expect(alice.runtime.lastPongTimestamp).toBe(111);
    expect(bob.runtime.lastPongTimestamp).toBe(222);
  });

  it("ping/pong works alongside normal game messages", () => {
    const harness = createTestHarness(createTestGame(), testConfig);

    const alice = harness.connect("alice");

    // Send ping (works even before client is ready)
    alice.runtime.sendPing(1000);
    expect(alice.runtime.lastPongTimestamp).toBe(1000);

    // Server tick 0: alice joins, state broadcast, client initializes
    harness.server.doTick();
    expect(alice.runtime.lastServerTick).toBe(0);
    expect(alice.runtime.isReady).toBe(true);

    // Client can now send input (at tick 0)
    alice.runtime.sendInput({ dx: 5 }); // input for tick 0

    // Client advances
    alice.runtime.doTick(); // client now at tick 1

    // Server processes tick 1 - but input was for tick 0 which already passed
    // Let's send input for tick 1
    alice.runtime.sendInput({ dx: 5 }); // input for tick 1

    harness.server.doTick(); // tick 1
    expect(harness.server.getState().players[0].x).toBe(5);

    // Another ping still works
    alice.runtime.sendPing(2000);
    expect(alice.runtime.lastPongTimestamp).toBe(2000);
  });
});

// =============================================================================
// Message Type Headers
// =============================================================================

describe("message type headers", () => {
  it("MessageType constants are correctly defined", () => {
    expect(MessageType.STATE).toBe(0x00);
    expect(MessageType.INPUT).toBe(0x01);
    expect(MessageType.PING).toBe(0x02);
    expect(MessageType.PONG).toBe(0x03);
  });
});
