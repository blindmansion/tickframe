/**
 * Shared test game definitions for integration tests.
 *
 * These games are designed to test different aspects of the framework:
 * - minimalGame: Simplest possible game, just tracks tick count
 * - inputGame: Game with input handling that modifies state
 * - playerGame: Game with player join/leave and per-player state
 */

import { schema, number, string, array } from "tickframe";

// =============================================================================
// Test Render Context
// =============================================================================

/**
 * A simple render context for testing.
 * Compatible with TestRenderContext from tickframe/testing.
 */
export interface TestRenderContext<T = unknown> {
  display(id: string, value: T): void;
}

// =============================================================================
// Minimal Game
// =============================================================================

/**
 * The simplest possible game - just tracks tick count.
 * Use for testing basic harness functionality, loops, and timing.
 */
export const minimalGameSchema = schema({
  tick: number(),
});

export const minimalInputSchema = schema({});

export type MinimalState = typeof minimalGameSchema._type;
export type MinimalInput = typeof minimalInputSchema._type;
export type MinimalConfig = Record<string, never>;

export const minimalGame = {
  schema: minimalGameSchema,
  inputSchema: minimalInputSchema,
  createInitialState: (): MinimalState => ({ tick: 0 }),
  tick: (tick: number, state: MinimalState) => {
    state.tick = tick;
  },
  render: (
    _playerId: string,
    state: MinimalState,
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: () => {},
  onLeave: () => {},
};

// =============================================================================
// Input Game
// =============================================================================

/**
 * A game where input modifies state.
 * Use for testing input flow, message routing, and state updates.
 */
export const inputGameSchema = schema({
  tick: number(),
  value: number(),
});

export const inputInputSchema = schema({
  increment: number(),
});

export type InputGameState = typeof inputGameSchema._type;
export type InputGameInput = typeof inputInputSchema._type;
export type InputGameConfig = Record<string, never>;

export const inputGame = {
  schema: inputGameSchema,
  inputSchema: inputInputSchema,
  createInitialState: (): InputGameState => ({ tick: 0, value: 0 }),
  tick: (
    tick: number,
    state: InputGameState,
    inputs: { playerId: string; input: InputGameInput }[]
  ) => {
    state.tick = tick;
    for (const { input } of inputs) {
      state.value += input.increment;
    }
  },
  render: (
    _playerId: string,
    state: InputGameState,
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: () => {},
  onLeave: () => {},
};

// =============================================================================
// Player Game
// =============================================================================

/**
 * A game with per-player state and join/leave handling.
 * Use for testing player lifecycle, multi-client scenarios, and per-player input.
 */
export const playerSchema = schema({
  id: string(),
  x: number(),
});

export const playerGameSchema = schema({
  tick: number(),
  players: array(playerSchema),
});

export const playerInputSchema = schema({
  dx: number(),
});

export type Player = typeof playerSchema._type;
export type PlayerGameState = typeof playerGameSchema._type;
export type PlayerGameInput = typeof playerInputSchema._type;
export type PlayerGameConfig = Record<string, never>;

export const playerGame = {
  schema: playerGameSchema,
  inputSchema: playerInputSchema,
  createInitialState: (): PlayerGameState => ({ tick: 0, players: [] }),
  tick: (
    tick: number,
    state: PlayerGameState,
    inputs: { playerId: string; input: PlayerGameInput }[]
  ) => {
    state.tick = tick;
    for (const { playerId, input } of inputs) {
      const player = state.players.find((p) => p.id === playerId);
      if (player) {
        player.x += input.dx;
      }
    }
  },
  render: (
    _playerId: string,
    state: PlayerGameState,
    ctx: TestRenderContext<{ tick: number; playerCount: number }>
  ) => {
    ctx.display("frame", {
      tick: state.tick,
      playerCount: state.players.length,
    });
  },
  onJoin: (playerId: string, state: PlayerGameState) => {
    state.players.push({ id: playerId, x: 0 });
  },
  onLeave: (playerId: string, state: PlayerGameState) => {
    const idx = state.players.findIndex((p) => p.id === playerId);
    if (idx !== -1) state.players.splice(idx, 1);
  },
};

// =============================================================================
// Resimulation Test Game
// =============================================================================

/**
 * A game designed for testing resimulation.
 * Has x, y coordinates that inputs modify, plus a tickCount.
 */
export const resimGameSchema = schema({
  x: number(),
  y: number(),
  tickCount: number(),
});

export const resimInputSchema = schema({
  dx: number(),
  dy: number(),
});

export type ResimState = typeof resimGameSchema._type;
export type ResimInput = typeof resimInputSchema._type;

export const resimGame = {
  schema: resimGameSchema,
  inputSchema: resimInputSchema,
  createInitialState: (): ResimState => ({ x: 0, y: 0, tickCount: 0 }),
  tick: (
    _tick: number,
    state: ResimState,
    inputs: { playerId: string; input: ResimInput }[]
  ) => {
    for (const { input } of inputs) {
      state.x += input.dx;
      state.y += input.dy;
    }
    state.tickCount++;
  },
  render: (_playerId: string, state: ResimState, ctx: TestRenderContext) => {
    ctx.display("state", state);
  },
  onJoin: () => {},
  onLeave: () => {},
};
