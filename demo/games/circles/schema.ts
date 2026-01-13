/**
 * Schema definitions for the circles game.
 * Super minimal: players have only an x position.
 * Plus: a renderOnly pendulum that swings as they move!
 */

import { schema, number, map, lerp, type Infer } from "tickframe";

// =============================================================================
// Player Schema
// =============================================================================

export const playerSchema = schema({
  x: number().interpolate(lerp),

  // RenderOnly fields - client-side spring-mass physics, not synced
  springX: number().renderOnly(), // X position of the mass
  springY: number().renderOnly(), // Y position of the mass
  springVx: number().renderOnly(), // X velocity
  springVy: number().renderOnly(), // Y velocity
}).initRenderOnly({
  // Initialize spring mass at player position
  springX: (owner) => owner.x,
  springY: () => 0,
  springVx: () => 0,
  springVy: () => 0,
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
