/**
 * Configuration schema for the arena game.
 * Defines the parameters used to initialize a game instance.
 */

import { schema, number, type Infer } from "../../tickframe";

export const configSchema = schema({
  arenaWidth: number(),
  arenaHeight: number(),
  playerSpeed: number(),
  projectileSpeed: number(),
  respawnDelay: number(), // ticks
});

export type Config = Infer<typeof configSchema>;

// Default configuration for quick setup
export const defaultConfig: Config = {
  arenaWidth: 800,
  arenaHeight: 600,
  playerSpeed: 5,
  projectileSpeed: 10,
  respawnDelay: 180, // 3 seconds at 60hz
};
