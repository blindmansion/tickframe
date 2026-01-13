/**
 * Configuration for the circles game.
 */

export interface Config {
  arenaWidth: number;
  playerSpeed: number;
}

export const defaultConfig: Config = {
  arenaWidth: 1600,
  playerSpeed: 10,
};
