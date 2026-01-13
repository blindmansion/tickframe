/**
 * Render function for the circles game.
 * Draws players as circles with trailing spring-mass systems (using renderOnly fields).
 */

import type { RenderView } from "tickframe";
import type { Config } from "./config";
import { gameSchema } from "./schema";

const CANVAS_HEIGHT = 200;
const SPRING_MASS_RADIUS = 8;

// Spring physics constants
const SPRING_CONSTANT = 0.15; // Stiffness (higher = stiffer)
const SPRING_DAMPING = 0.85; // Velocity damping (0-1, higher = less damping)
const GRAVITY = 500; // px/s^2 downward acceleration
const DT = 1 / 60; // Physics timestep

export function render(
  playerId: string,
  state: RenderView<typeof gameSchema>,
  ctx: CanvasRenderingContext2D,
  config: Config
): void {
  const PLAYER_RADIUS = config.playerRadius;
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

  // Draw players with spring-mass systems
  const y = CANVAS_HEIGHT / 2;
  for (const [id, player] of state.players) {
    // Ensure renderOnly fields are initialized (they might be undefined for new players)
    const needsInit =
      player.springX === undefined ||
      player.springY === undefined ||
      player.springVx === undefined ||
      player.springVy === undefined ||
      isNaN(player.springX) ||
      isNaN(player.springY) ||
      isNaN(player.springVx) ||
      isNaN(player.springVy);

    if (needsInit) {
      player.springX = player.x;
      player.springY = y;
      player.springVx = 0;
      player.springVy = 0;
    }

    // Update spring physics (renderOnly fields are mutable here!)
    // Simple spring: anchor point is the player position.
    const targetX = player.x;
    const targetY = y;

    // Spring force: F = -k * displacement
    const dx = player.springX - targetX;
    const dy = player.springY - targetY;

    const forceX = -SPRING_CONSTANT * dx;
    const forceY = -SPRING_CONSTANT * dy;

    // Update velocity with spring force (F = ma, assuming m = 1)
    player.springVx += forceX;
    player.springVy += forceY + GRAVITY * DT;

    // Apply damping
    player.springVx *= SPRING_DAMPING;
    player.springVy *= SPRING_DAMPING;

    // Update position
    player.springX += player.springVx * DT;
    player.springY += player.springVy * DT;

    // Draw spring as a line
    ctx.strokeStyle = id === playerId ? "#ffed4a80" : "#4fffcc80";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(player.x, y);
    ctx.lineTo(player.springX, player.springY);
    ctx.stroke();

    // Draw spring mass
    ctx.fillStyle = id === playerId ? "#ff6b6b" : "#ff9999";
    ctx.beginPath();
    ctx.arc(player.springX, player.springY, SPRING_MASS_RADIUS, 0, Math.PI * 2);
    ctx.fill();

    // Add border to mass
    ctx.strokeStyle = id === playerId ? "#ff4444" : "#ff6666";
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw player circle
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
