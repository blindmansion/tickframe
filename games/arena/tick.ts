/**
 * Tick function for the arena game.
 * Handles movement, shooting, collision detection.
 */

import type { Config } from "./config";
import type { GameState, Input, Player, Projectile } from "./schema";
import type { PlayerInput } from "../../tickframe";

// Store config at module level (set during game creation)
let gameConfig: Config;

export function setConfig(config: Config): void {
  gameConfig = config;
}

export function tick(
  currentTick: number,
  state: GameState,
  inputs: PlayerInput<Input>[]
): void {
  state.tick = currentTick;

  // Process player inputs
  for (const { playerId, input } of inputs) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player || !player.alive) continue;

    // Movement
    player.x += input.dx * gameConfig.playerSpeed;
    player.y += input.dy * gameConfig.playerSpeed;
    player.angle = input.aimAngle;

    // Clamp to arena bounds
    player.x = Math.max(0, Math.min(state.arenaWidth, player.x));
    player.y = Math.max(0, Math.min(state.arenaHeight, player.y));

    // Shooting
    if (input.shoot) {
      spawnProjectile(state, player);
    }
  }

  // Update projectiles
  updateProjectiles(state);

  // Check collisions
  checkCollisions(state);
}

function spawnProjectile(state: GameState, player: Player): void {
  const projectile: Projectile = {
    id: `proj_${state.tick}_${player.id}`,
    ownerId: player.id,
    x: player.x,
    y: player.y,
    vx: Math.cos(player.angle) * gameConfig.projectileSpeed,
    vy: Math.sin(player.angle) * gameConfig.projectileSpeed,
  };
  state.projectiles.push(projectile);
}

function updateProjectiles(state: GameState): void {
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i];
    proj.x += proj.vx;
    proj.y += proj.vy;

    // Remove if out of bounds
    if (
      proj.x < 0 ||
      proj.x > state.arenaWidth ||
      proj.y < 0 ||
      proj.y > state.arenaHeight
    ) {
      state.projectiles.splice(i, 1);
    }
  }
}

function checkCollisions(state: GameState): void {
  const hitRadius = 20;

  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const proj = state.projectiles[i];

    for (const player of state.players) {
      // Don't hit yourself or dead players
      if (player.id === proj.ownerId || !player.alive) continue;

      const dx = player.x - proj.x;
      const dy = player.y - proj.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist < hitRadius) {
        // Hit!
        player.health -= 25;
        state.projectiles.splice(i, 1);

        if (player.health <= 0) {
          player.alive = false;
          // Award score to shooter
          const shooter = state.players.find((p) => p.id === proj.ownerId);
          if (shooter) shooter.score += 1;
        }
        break;
      }
    }
  }
}
