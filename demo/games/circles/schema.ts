/**
 * Schema definitions for the circles game.
 * Super minimal: players have only an x position.
 */

import { schema, number, map, lerp, type Infer } from "tickframe";

// =============================================================================
// Player Schema
// =============================================================================

export const playerSchema = schema({
  x: number().interpolate(lerp),
});

// =============================================================================
// Game State Schema
// =============================================================================

export const gameSchema = schema({
  players: map(playerSchema).predict(),
  arenaWidth: number(),
});

// =============================================================================
// Input Schema
// =============================================================================

export const inputSchema = schema({
  dx: number(), // -1, 0, or 1
});

// =============================================================================
// Type Exports
// =============================================================================

export type Player = Infer<typeof playerSchema>;
export type GameState = Infer<typeof gameSchema>;
export type Input = Infer<typeof inputSchema>;
