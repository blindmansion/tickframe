/**
 * Render function for the arena game.
 * Draws the game state to a canvas.
 */

import type { RenderView } from "tickframe";
import type { Config } from "./config";
import { gameSchema } from "./schema";

// Debug: count render calls
let renderCount = 0;

export function render(
  playerId: string,
  state: RenderView<typeof gameSchema>,
  ctx: CanvasRenderingContext2D,
  config: Config
): void {
  // Debug logging
  renderCount++;
  if (renderCount % 60 === 1) {
    console.log(`[render] Frame ${renderCount}, playerId: ${playerId}, players: ${state.players.size}`);
  }

  // Clear
  ctx.fillStyle = "#1a1a2e";
  ctx.fillRect(0, 0, config.arenaWidth, config.arenaHeight);

  // Draw players
  for (const [id, player] of state.players) {
    if (!player.alive) continue;

    // Player body - highlight local player
    ctx.fillStyle = id === playerId ? "#f9ed69" : "#4ecca3";
    ctx.beginPath();
    ctx.arc(player.x, player.y, 15, 0, Math.PI * 2);
    ctx.fill();

    // Aim direction
    ctx.strokeStyle = "#eeeeee";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(
      player.x + Math.cos(player.angle) * 25,
      player.y + Math.sin(player.angle) * 25
    );
    ctx.stroke();

    // Health bar
    const barWidth = 30;
    const barHeight = 4;
    ctx.fillStyle = "#e94560";
    ctx.fillRect(player.x - barWidth / 2, player.y - 25, barWidth, barHeight);
    ctx.fillStyle = "#4ecca3";
    ctx.fillRect(
      player.x - barWidth / 2,
      player.y - 25,
      barWidth * (player.health / 100),
      barHeight
    );
  }

  // Draw projectiles
  ctx.fillStyle = "#f9ed69";
  for (const [_id, proj] of state.projectiles) {
    ctx.beginPath();
    ctx.arc(proj.x, proj.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Draw scores
  ctx.fillStyle = "#eeeeee";
  ctx.font = "14px monospace";
  let y = 20;
  for (const [id, player] of state.players) {
    ctx.fillText(`${id}: ${player.score}`, 10, y);
    y += 18;
  }
}
