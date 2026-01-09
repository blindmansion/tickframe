/**
 * Initial state creation for the arena game.
 */

import type { Config } from "./config";
import type { GameState } from "./schema";

export function createInitialState(config: Config): GameState {
  return {
    tick: 0,
    players: [],
    projectiles: [],
    arenaWidth: config.arenaWidth,
    arenaHeight: config.arenaHeight,
  };
}
