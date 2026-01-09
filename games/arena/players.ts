/**
 * Player join/leave handlers for the arena game.
 */

import type { GameState, Player } from "./schema";

export function onJoin(playerId: string, state: GameState): void {
  // Spawn at random position
  const player: Player = {
    id: playerId,
    x: Math.random() * state.arenaWidth,
    y: Math.random() * state.arenaHeight,
    angle: 0,
    health: 100,
    score: 0,
    alive: true,
  };
  state.players.push(player);
}

export function onLeave(playerId: string, state: GameState): void {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx !== -1) {
    state.players.splice(idx, 1);
  }
}
