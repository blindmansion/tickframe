/**
 * Initial state creation for the arena game.
 */

import type { Config } from "./config";
import type { GameState } from "./schema";

export function createInitialState(config: Config): GameState {
  return {
    players: new Map(),
    projectiles: new Map(),
    arenaWidth: config.arenaWidth,
    arenaHeight: config.arenaHeight,
  };
}
