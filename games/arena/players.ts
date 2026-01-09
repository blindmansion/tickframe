/**
 * Player join/leave handlers for the arena game.
 */

import type { Config } from "./config";
import type { GameState, Player } from "./schema";

export function onJoin(
  playerId: string,
  state: GameState,
  config: Config
): void {
  // Spawn at random position within arena bounds
  const player: Player = {
    id: playerId,
    x: Math.random() * config.arenaWidth,
    y: Math.random() * config.arenaHeight,
    angle: 0,
    health: 100,
    score: 0,
    alive: true,
  };
  state.players.push(player);
}

export function onLeave(
  playerId: string,
  state: GameState,
  _config: Config
): void {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx !== -1) {
    state.players.splice(idx, 1);
  }
}
