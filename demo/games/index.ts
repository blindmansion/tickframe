/**
 * Game Registry - Central registry of all available games.
 *
 * This module exports:
 * - `games` object keyed by gameId
 * - Each entry contains server/client definitions, default config, and runtime options
 * - Type exports for GameId and GameRegistryEntry
 */

import {
  toServerDefinition,
  toClientDefinition,
  DEFAULT_RUNTIME_OPTIONS,
} from "tickframe";

// Import games
import {
  arenaGame,
  defaultConfig as arenaDefaultConfig,
  type Config as ArenaConfig,
} from "./arena";
import {
  circlesGame,
  defaultConfig as circlesDefaultConfig,
  type Config as CirclesConfig,
} from "./circles";

// =============================================================================
// Registry
// =============================================================================

export const games = {
  arena: {
    id: "arena" as const,
    name: "Arena",
    serverDefinition: toServerDefinition(arenaGame),
    clientDefinition: toClientDefinition(arenaGame),
    defaultConfig: arenaDefaultConfig,
    runtimeOptions: { ...DEFAULT_RUNTIME_OPTIONS },
  },
  circles: {
    id: "circles" as const,
    name: "Circles",
    serverDefinition: toServerDefinition(circlesGame),
    clientDefinition: toClientDefinition(circlesGame),
    defaultConfig: circlesDefaultConfig,
    runtimeOptions: { ...DEFAULT_RUNTIME_OPTIONS },
  },
};

// =============================================================================
// Type Exports
// =============================================================================

export type GameId = keyof typeof games;

export type GameRegistry = typeof games;

// Re-export game-specific types for convenience
export type { ArenaConfig, CirclesConfig };
