/**
 * Tick function for the arena game.
 * Handles movement, shooting, collision detection.
 */

import type { Config } from "./config";
import type { GameState, Input, Projectile } from "./schema";
import type { PlayerInput, Ref } from "tickframe";

// Counter for generating unique projectile IDs within a tick
let projectileCounter = 0;

export function tick(
  currentTick: number,
  state: GameState,
  inputs: PlayerInput<Input>[],
  config: Config
): void {
  // Reset projectile counter each tick
  projectileCounter = 0;

  // Process player inputs
  for (const { playerId, input } of inputs) {
    const player = state.players.get(playerId);
    if (!player || !player.alive) continue;

    // Movement
    player.x += input.dx * config.playerSpeed;
    player.y += input.dy * config.playerSpeed;
    player.angle = input.aimAngle;

    // Clamp to arena bounds
    player.x = Math.max(0, Math.min(state.arenaWidth, player.x));
    player.y = Math.max(0, Math.min(state.arenaHeight, player.y));

    // Shooting
    if (input.shoot) {
      spawnProjectile(
        currentTick,
        state,
        playerId,
        player.x,
        player.y,
        player.angle,
        config
      );
    }
  }

  // Update projectiles
  updateProjectiles(state);

  // Check collisions
  checkCollisions(state);
}

function spawnProjectile(
  tick: number,
  state: GameState,
  ownerId: Ref<typeof import("./schema").playerSchema._type>,
  x: number,
  y: number,
  angle: number,
  config: Config
): void {
  const projectileId = `proj_${tick}_${projectileCounter++}`;
  const projectile: Projectile = {
    ownerId,
    x,
    y,
    vx: Math.cos(angle) * config.projectileSpeed,
    vy: Math.sin(angle) * config.projectileSpeed,
  };
  state.projectiles.set(projectileId, projectile);
}

function updateProjectiles(state: GameState): void {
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

function checkCollisions(state: GameState): void {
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
          // Award score to shooter (use ref to look up)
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
