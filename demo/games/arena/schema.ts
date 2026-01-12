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
  id,
  lerp,
  lerpAngle,
  type Infer,
} from "tickframe";

// =============================================================================
// Player Schema
// =============================================================================

// Note: No `id` field needed - the map key IS the player ID
export const playerSchema = schema({
  // Input-driven fields (modified in applyInput)
  x: number().interpolate(lerp).clientAuth(),
  y: number().interpolate(lerp).clientAuth(),
  angle: number().interpolate(lerpAngle).clientAuth(),
  wantsToShoot: boolean().clientAuth(), // Shoot intent from input

  // Server-authoritative fields (modified in tick)
  health: number(),
  score: number(),
  alive: boolean(),
});

// =============================================================================
// Projectile Schema
// =============================================================================

// The .predict('ownerId') marks this schema as owned by the player
// whose ID is in the 'ownerId' field. Ownership implies prediction:
// - Owner's client: predicts this projectile
// - Other clients: interpolate toward server state
export const projectileSchema = schema({
  ownerId: id(playerSchema), // Typed reference to player in players map
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
}).predict("ownerId");

// =============================================================================
// Game State Schema
// =============================================================================

export const gameSchema = schema({
  // .predict() tells runtime that map keys ARE player IDs
  // This enables automatic ownership detection for prediction
  players: map(playerSchema).predict(),
  projectiles: map(projectileSchema), // Ownership via .predict('ownerId') in projectileSchema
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
