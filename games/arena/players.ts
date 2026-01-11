/**
 * Player join/leave handlers for the arena game.
 */

import type { TickView } from "tickframe";
import type { Config } from "./config";
import type { Player } from "./schema";
import { gameSchema } from "./schema";

export function onJoin(
  playerId: string,
  state: TickView<typeof gameSchema>,
  config: Config
): void {
  // Spawn at random position within arena bounds
  const player: Player = {
    x: Math.random() * config.arenaWidth,
    y: Math.random() * config.arenaHeight,
    angle: 0,
    wantsToShoot: false,
    health: 100,
    score: 0,
    alive: true,
  };
  state.players.set(playerId, player);
}

export function onLeave(
  playerId: string,
  state: TickView<typeof gameSchema>,
  _config: Config
): void {
  state.players.delete(playerId);
}
