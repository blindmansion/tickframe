/**
 * Player join/leave handlers for the circles game.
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
  // Spawn at center
  const player: Player = {
    x: config.arenaWidth / 2,
  };
  // Ensure center is within visible bounds given radius.
  const r = config.playerRadius;
  player.x = Math.max(r, Math.min(config.arenaWidth - r, player.x));
  state.players.set(playerId, player);
}

export function onLeave(
  playerId: string,
  state: TickView<typeof gameSchema>,
  _config: Config
): void {
  state.players.delete(playerId);
}
