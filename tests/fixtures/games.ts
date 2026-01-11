/**
 * Shared test game definitions for integration tests.
 *
 * These games are designed to test different aspects of the framework:
 * - minimalGame: Simplest possible game, just tracks tick count
 * - inputGame: Game with input handling that modifies state
 * - playerGame: Game with player join/leave and per-player state
 */

import {
  schema,
  number,
  string,
  array,
  type ApplyInputView,
  type TickView,
  type RenderView,
} from "tickframe";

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
  applyInput: (
    _playerId: string,
    _input: MinimalInput,
    _state: ApplyInputView<typeof minimalGameSchema>,
    _config: MinimalConfig
  ) => {
    // No inputs to apply
  },
  tick: (
    tick: number,
    state: TickView<typeof minimalGameSchema>,
    _config: MinimalConfig
  ) => {
    state.tick = tick;
  },
  render: (
    _playerId: string,
    state: RenderView<typeof minimalGameSchema>,
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: (
    _playerId: string,
    _state: TickView<typeof minimalGameSchema>,
    _config: MinimalConfig
  ) => {},
  onLeave: (
    _playerId: string,
    _state: TickView<typeof minimalGameSchema>,
    _config: MinimalConfig
  ) => {},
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

// Store pending increments from applyInput
const pendingIncrements: number[] = [];

export const inputGame = {
  schema: inputGameSchema,
  inputSchema: inputInputSchema,
  createInitialState: (): InputGameState => ({ tick: 0, value: 0 }),
  applyInput: (
    _playerId: string,
    input: InputGameInput,
    _state: ApplyInputView<typeof inputGameSchema>,
    _config: InputGameConfig
  ) => {
    // Record increment for processing in tick
    pendingIncrements.push(input.increment);
  },
  tick: (
    tick: number,
    state: TickView<typeof inputGameSchema>,
    _config: InputGameConfig
  ) => {
    state.tick = tick;
    for (const increment of pendingIncrements) {
      state.value += increment;
    }
    pendingIncrements.length = 0;
  },
  render: (
    _playerId: string,
    state: RenderView<typeof inputGameSchema>,
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: (
    _playerId: string,
    _state: TickView<typeof inputGameSchema>,
    _config: InputGameConfig
  ) => {},
  onLeave: (
    _playerId: string,
    _state: TickView<typeof inputGameSchema>,
    _config: InputGameConfig
  ) => {},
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

// Store pending movements from applyInput
const pendingMovements: Array<{ playerId: string; dx: number }> = [];

export const playerGame = {
  schema: playerGameSchema,
  inputSchema: playerInputSchema,
  createInitialState: (): PlayerGameState => ({ tick: 0, players: [] }),
  applyInput: (
    playerId: string,
    input: PlayerGameInput,
    _state: ApplyInputView<typeof playerGameSchema>,
    _config: PlayerGameConfig
  ) => {
    // Record movement for processing in tick
    pendingMovements.push({ playerId, dx: input.dx });
  },
  tick: (
    tick: number,
    state: TickView<typeof playerGameSchema>,
    _config: PlayerGameConfig
  ) => {
    state.tick = tick;
    for (const { playerId, dx } of pendingMovements) {
      const player = state.players.find((p) => p.id === playerId);
      if (player) {
        player.x += dx;
      }
    }
    pendingMovements.length = 0;
  },
  render: (
    _playerId: string,
    state: RenderView<typeof playerGameSchema>,
    ctx: TestRenderContext<{ tick: number; playerCount: number }>
  ) => {
    ctx.display("frame", {
      tick: state.tick,
      playerCount: state.players.length,
    });
  },
  onJoin: (
    playerId: string,
    state: TickView<typeof playerGameSchema>,
    _config: PlayerGameConfig
  ) => {
    state.players.push({ id: playerId, x: 0 });
  },
  onLeave: (
    playerId: string,
    state: TickView<typeof playerGameSchema>,
    _config: PlayerGameConfig
  ) => {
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

// Store pending movements for resimulation game
const resimPendingMovements: Array<{ dx: number; dy: number }> = [];

export const resimGame = {
  schema: resimGameSchema,
  inputSchema: resimInputSchema,
  createInitialState: (): ResimState => ({ x: 0, y: 0, tickCount: 0 }),
  applyInput: (
    _playerId: string,
    input: ResimInput,
    _state: ApplyInputView<typeof resimGameSchema>,
    _config: Record<string, never>
  ) => {
    resimPendingMovements.push({ dx: input.dx, dy: input.dy });
  },
  tick: (
    _tick: number,
    state: TickView<typeof resimGameSchema>,
    _config: Record<string, never>
  ) => {
    for (const { dx, dy } of resimPendingMovements) {
      state.x += dx;
      state.y += dy;
    }
    resimPendingMovements.length = 0;
    state.tickCount++;
  },
  render: (
    _playerId: string,
    state: RenderView<typeof resimGameSchema>,
    ctx: TestRenderContext
  ) => {
    ctx.display("state", state);
  },
  onJoin: (
    _playerId: string,
    _state: TickView<typeof resimGameSchema>,
    _config: Record<string, never>
  ) => {},
  onLeave: (
    _playerId: string,
    _state: TickView<typeof resimGameSchema>,
    _config: Record<string, never>
  ) => {},
};
