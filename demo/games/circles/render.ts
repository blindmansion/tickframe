/**
 * Render function for the circles game.
 * Draws players as circles on a horizontal line.
 */

import type { RenderView } from "tickframe";
import type { Config } from "./config";
import { gameSchema } from "./schema";

const CANVAS_HEIGHT = 200;
const PLAYER_RADIUS = 20;

export function render(
  playerId: string,
  state: RenderView<typeof gameSchema>,
  ctx: CanvasRenderingContext2D,
  _config: Config
): void {
  // Clear
  ctx.fillStyle = "#0f0f23";
  ctx.fillRect(0, 0, state.arenaWidth, CANVAS_HEIGHT);

  // Draw a ground line
  ctx.strokeStyle = "#333";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, CANVAS_HEIGHT / 2);
  ctx.lineTo(state.arenaWidth, CANVAS_HEIGHT / 2);
  ctx.stroke();

  // Draw players as circles
  const y = CANVAS_HEIGHT / 2;
  for (const [id, player] of state.players) {
    // Local player is yellow, others are teal
    ctx.fillStyle = id === playerId ? "#ffd700" : "#00d4aa";
    ctx.beginPath();
    ctx.arc(player.x, y, PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Add a subtle border
    ctx.strokeStyle = id === playerId ? "#ffed4a" : "#4fffcc";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
