/**
 * Tick and applyInput functions for the arena game.
 *
 * applyInput: Handles input-driven state changes (movement, shoot intent)
 * tick: Handles simulation logic (projectile spawning/physics, collisions)
 */

import type { ApplyInputView, TickView } from "tickframe";
import type { Config } from "./config";
import type { Input, Projectile } from "./schema";
import { gameSchema } from "./schema";

// Counter for generating unique projectile IDs within a tick
let projectileCounter = 0;

/**
 * Apply a player's input to the game state.
 *
 * This handles input-driven state changes on clientAuth fields:
 * - Player movement (x, y, angle)
 * - Shoot intent (wantsToShoot)
 *
 * These fields are marked clientAuth in the schema, so they're
 * mutable here and the runtime handles prediction/reconciliation.
 */
export function applyInput(
  playerId: string,
  input: Input,
  state: ApplyInputView<typeof gameSchema>,
  config: Config
): void {
  const player = state.players.get(playerId);
  if (!player || !player.alive) return;

  // Movement
  player.x += input.dx * config.playerSpeed;
  player.y += input.dy * config.playerSpeed;
  player.angle = input.aimAngle;

  // Clamp to arena bounds
  player.x = Math.max(0, Math.min(state.arenaWidth, player.x));
  player.y = Math.max(0, Math.min(state.arenaHeight, player.y));

  // Record shoot intent (tick will spawn the projectile)
  player.wantsToShoot = input.shoot;
}

/**
 * Tick function - processes simulation logic after inputs are applied.
 *
 * This handles server-authoritative game logic:
 * - Projectile spawning (from shoot intent)
 * - Projectile physics (movement)
 * - Collision detection
 * - Health/score/alive updates
 */
export function tick(
  currentTick: number,
  state: TickView<typeof gameSchema>,
  config: Config
): void {
  // Reset projectile counter each tick
  projectileCounter = 0;

  // Spawn projectiles for players who want to shoot
  for (const [playerId, player] of state.players) {
    if (player.wantsToShoot && player.alive) {
      spawnProjectile(currentTick, state, playerId, player, config);
    }
  }

  // Update projectiles
  updateProjectiles(state);

  // Check collisions
  checkCollisions(state);
}

function spawnProjectile(
  tick: number,
  state: TickView<typeof gameSchema>,
  ownerId: string,
  player: { x: number; y: number; angle: number },
  config: Config
): void {
  const projectileId = `proj_${tick}_${projectileCounter++}`;
  const projectile: Projectile = {
    ownerId: ownerId, // playerId() field is just a string
    x: player.x,
    y: player.y,
    vx: Math.cos(player.angle) * config.projectileSpeed,
    vy: Math.sin(player.angle) * config.projectileSpeed,
  };
  state.projectiles.set(projectileId, projectile);
}

function updateProjectiles(state: TickView<typeof gameSchema>): void {
  const toRemove: string[] = [];

  for (const [id, proj] of state.projectiles) {
    proj.x += proj.vx;
    proj.y += proj.vy;

    // Mark for removal if out of bounds
    if (
      proj.x < 0 ||
      proj.x > state.arenaWidth ||
      proj.y < 0 ||
      proj.y > state.arenaHeight
    ) {
      toRemove.push(id);
    }
  }

  // Remove out-of-bounds projectiles
  for (const id of toRemove) {
    state.projectiles.delete(id);
  }
}

function checkCollisions(state: TickView<typeof gameSchema>): void {
  const hitRadius = 20;
  const toRemove: string[] = [];

  for (const [projId, proj] of state.projectiles) {
    for (const [playerId, player] of state.players) {
      // Don't hit yourself or dead players
      if (playerId === proj.ownerId || !player.alive) continue;

      const dx = player.x - proj.x;
      const dy = player.y - proj.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < hitRadius) {
        // Hit!
        player.health -= 25;
        toRemove.push(projId);

        if (player.health <= 0) {
          player.alive = false;
          // Award score to shooter
          const shooter = state.players.get(proj.ownerId);
          if (shooter) shooter.score += 1;
        }
        break;
      }
    }
  }

  // Remove hit projectiles
  for (const id of toRemove) {
    state.projectiles.delete(id);
  }
}
