/**
 * Tick and applyInput functions for the circles game.
 */

import type { ApplyInputView, TickView } from "tickframe";
import type { Config } from "./config";
import type { Input } from "./schema";
import { gameSchema } from "./schema";

/**
 * Apply a player's input to the game state.
 * Just moves the player left/right.
 */
export function applyInput(
  playerId: string,
  input: Input,
  state: ApplyInputView<typeof gameSchema>,
  config: Config
): void {
  const player = state.players.get(playerId);
  if (!player) return;

  // Move left/right
  player.x += input.dx * config.playerSpeed;

  // Clamp to arena bounds
  player.x = Math.max(0, Math.min(state.arenaWidth, player.x));
}

/**
 * Tick function - nothing to do for this simple game.
 */
export function tick(
  _currentTick: number,
  _state: TickView<typeof gameSchema>,
  _config: Config
): void {
  // No server-authoritative logic needed
}
