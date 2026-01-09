/**
 * Schema definitions for the arena game.
 * This file defines the structure of game state and player input,
 * and exports type aliases for use in other files.
 */

import {
  schema,
  number,
  boolean,
  map,
  ref,
  lerp,
  lerpAngle,
  type Infer,
} from "../../tickframe";

// =============================================================================
// Player Schema
// =============================================================================

// Note: No `id` field needed - the map key IS the player ID
export const playerSchema = schema({
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  angle: number().interpolate(lerpAngle),
  health: number(),
  score: number(),
  alive: boolean(),
});

// =============================================================================
// Projectile Schema
// =============================================================================

// Note: No `id` field needed - the map key IS the projectile ID
export const projectileSchema = schema({
  ownerId: ref(playerSchema), // Typed reference to a player
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
});

// =============================================================================
// Game State Schema
// =============================================================================

export const gameSchema = schema({
  players: map(playerSchema), // Map<string, Player>
  projectiles: map(projectileSchema), // Map<string, Projectile>
  arenaWidth: number(),
  arenaHeight: number(),
});

// =============================================================================
// Input Schema
// =============================================================================

export const inputSchema = schema({
  dx: number(), // -1, 0, or 1
  dy: number(), // -1, 0, or 1
  aimAngle: number(),
  shoot: boolean(),
});

// =============================================================================
// Type Exports
// =============================================================================

// These type aliases make other files cleaner
export type Player = Infer<typeof playerSchema>;
export type Projectile = Infer<typeof projectileSchema>;
export type GameState = Infer<typeof gameSchema>;
export type Input = Infer<typeof inputSchema>;
