/**
 * Configuration type for the arena game.
 * Defines the parameters used to initialize a game instance.
 */

export interface Config {
  arenaWidth: number;
  arenaHeight: number;
  playerSpeed: number;
  projectileSpeed: number;
  respawnDelay: number; // ticks
}

// Default configuration for quick setup
export const defaultConfig: Config = {
  arenaWidth: 800,
  arenaHeight: 600,
  playerSpeed: 5,
  projectileSpeed: 10,
  respawnDelay: 180, // 3 seconds at 60hz
};
