/**
 * Arena Game - A simple multiplayer shooter.
 *
 * This file assembles the complete game definition from separate modules.
 * This is the recommended structure for larger games.
 */

import { defineGame } from "../../tickframe";

// Import schemas
import { gameSchema, inputSchema } from "./schema";

// Import config
import { configSchema } from "./config";
export { defaultConfig, configSchema } from "./config";
export type { Config } from "./config";

// Import game logic
import { createInitialState } from "./init";
import { tick } from "./tick";
import { onJoin, onLeave } from "./players";
import { render } from "./render";

// =============================================================================
// Assemble the Game Definition
// =============================================================================

export const arenaGame = defineGame({
  schema: gameSchema,
  inputSchema,
  configSchema,

  createInitialState,
  tick,
  render,
  onJoin,
  onLeave,
});

// Re-export types for consumers
export type { GameState, Input, Player, Projectile } from "./schema";
