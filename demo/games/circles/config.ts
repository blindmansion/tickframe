/**
 * Configuration for the circles game.
 */

export interface Config {
  arenaWidth: number;
  playerSpeed: number;
  playerRadius: number;
  collisionIterations: number;
}

export const defaultConfig: Config = {
  arenaWidth: 1600,
  playerSpeed: 10,
  playerRadius: 20,
  collisionIterations: 6,
};
