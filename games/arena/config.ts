/**
 * Configuration for the arena game.
 * Defines the parameters used to initialize a game instance.
 *
 * Config is a plain TypeScript type — developers can use any validation
 * library they prefer (Zod, io-ts, etc.). Config is passed via HTTP/JSON
 * before the WebSocket game session starts.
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
