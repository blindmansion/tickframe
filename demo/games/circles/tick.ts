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
  const r = config.playerRadius;
  player.x = Math.max(r, Math.min(state.arenaWidth - r, player.x));
}

/**
 * Tick function - resolve player/player collisions so circles can push each other.
 */
export function tick(
  _currentTick: number,
  _state: TickView<typeof gameSchema>,
  _config: Config
): void {
  const state = _state;
  const config = _config;

  if (state.players.size <= 1) return;

  const r = config.playerRadius;
  const minDist = r * 2;
  const minX = r;
  const maxX = state.arenaWidth - r;

  // Deterministic ordering: sort by x, then by id.
  const entries = Array.from(state.players.entries()).sort(([idA, a], [idB, b]) => {
    const dx = a.x - b.x;
    if (dx !== 0) return dx;
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });

  // Simple iterative solver: repeatedly separate overlapping neighbors.
  for (let iter = 0; iter < config.collisionIterations; iter++) {
    let any = false;

    for (let i = 0; i < entries.length - 1; i++) {
      const a = entries[i][1];
      const b = entries[i + 1][1];

      const dx = b.x - a.x; // >= 0 due to sort
      if (dx >= minDist) continue;

      const overlap = minDist - dx;
      const push = overlap / 2;

      a.x -= push;
      b.x += push;

      // Keep within arena bounds (centers stay on-screen).
      a.x = Math.max(minX, Math.min(maxX, a.x));
      b.x = Math.max(minX, Math.min(maxX, b.x));

      // Maintain sort invariant locally for next comparisons.
      if (a.x > b.x) {
        const mid = (a.x + b.x) / 2;
        a.x = mid - 0.000001;
        b.x = mid + 0.000001;
      }

      any = true;
    }

    if (!any) break;
    // Re-sort since clamping/pushes can change ordering.
    entries.sort(([idA, a], [idB, b]) => {
      const dx = a.x - b.x;
      if (dx !== 0) return dx;
      return idA < idB ? -1 : idA > idB ? 1 : 0;
    });
  }
}
