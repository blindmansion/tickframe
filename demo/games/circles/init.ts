/**
 * Initial state creation for the circles game.
 */

import type { Config } from "./config";
import type { GameState } from "./schema";

export function createInitialState(config: Config): GameState {
  return {
    players: new Map(),
    arenaWidth: config.arenaWidth,
  };
}
