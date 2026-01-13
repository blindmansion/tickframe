/**
 * Arena Game - A simple multiplayer shooter.
 *
 * This file assembles the complete game definition from separate modules.
 * This is the recommended structure for larger games.
 */

import { defineGame, type RenderView } from "tickframe";

// Import schemas
import { gameSchema, inputSchema, type Input } from "./schema";

// Import config
export { defaultConfig } from "./config";
export type { Config } from "./config";

// Import game logic
import { createInitialState } from "./init";
import { applyInput, tick } from "./tick";
import { onJoin, onLeave } from "./players";
import { render } from "./render";
import type { Config } from "./config";

// =============================================================================
// Raw Input Type (what the browser provides)
// =============================================================================

/**
 * Raw input from the browser before transformation.
 * Contains mouse position in canvas coordinates.
 */
interface RawInput {
  dx: number;
  dy: number;
  mouseX: number;
  mouseY: number;
  shoot: boolean;
}

// =============================================================================
// Transform Input
// =============================================================================

/**
 * Transform raw browser input into game input.
 * Calculates aim angle from mouse position relative to player position.
 */
function transformInput(
  raw: unknown,
  state: RenderView<typeof gameSchema>,
  playerId: string,
  ctx: CanvasRenderingContext2D,
  _config: Config
): Input {
  const { dx, dy, mouseX, mouseY, shoot } = raw as RawInput;

  // Get player position for aim calculation
  const player = state.players.get(playerId);
  const playerX = player?.x ?? ctx.canvas.width / 2;
  const playerY = player?.y ?? ctx.canvas.height / 2;

  // Calculate aim angle from player to mouse
  const aimAngle = Math.atan2(mouseY - playerY, mouseX - playerX);

  return { dx, dy, aimAngle, shoot };
}

// =============================================================================
// Assemble the Game Definition
// =============================================================================

export const arenaGame = defineGame({
  schema: gameSchema,
  inputSchema,

  createInitialState,
  applyInput,
  tick,
  render,
  transformInput,
  onJoin,
  onLeave,
});

// Re-export types for consumers
export type { GameState, Input, Player, Projectile } from "./schema";
