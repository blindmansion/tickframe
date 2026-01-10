import type { FieldType, Infer } from "../schema";

// =============================================================================
// Runtime Options (Framework-defined)
// =============================================================================

/**
 * Framework-defined options shared by both server and client runtimes.
 * These are configuration values for the framework itself, not game-specific config.
 */
export interface RuntimeOptions {
  /**
   * The tick rate in Hz (ticks per second).
   * Both client and server should use the same value for determinism.
   * @default 20
   */
  tickRate: number;
}

/**
 * Default runtime options.
 */
export const DEFAULT_RUNTIME_OPTIONS: RuntimeOptions = {
  tickRate: 20,
};

// =============================================================================
// Callback Types
// =============================================================================

/**
 * A player's input for a given tick.
 */
export interface PlayerInput<I> {
  playerId: string;
  input: I;
}

/**
 * Tick function called each simulation step.
 * @param tick - The current tick number (0-indexed).
 * @param state - The current game state (mutate in place).
 * @param inputs - Array of player inputs for this tick, sorted by playerId for determinism.
 * @param config - The game configuration (read-only).
 */
export type TickFn<T, I, C> = (
  tick: number,
  state: T,
  inputs: PlayerInput<I>[],
  config: C
) => void;

/**
 * Render function called each frame.
 * @param playerId - The local player's ID.
 * @param state - The interpolated game state (read-only).
 * @param ctx - The rendering context.
 * @param config - The game configuration (read-only).
 */
export type RenderFn<T, Ctx, C> = (
  playerId: string,
  state: T,
  ctx: Ctx,
  config: C
) => void;

/**
 * Called when a player joins the game.
 * @param playerId - The ID of the joining player.
 * @param state - The current game state (mutate to add player).
 * @param config - The game configuration (read-only).
 */
export type OnJoinFn<T, C> = (playerId: string, state: T, config: C) => void;

/**
 * Called when a player leaves the game.
 * @param playerId - The ID of the leaving player.
 * @param state - The current game state (mutate to remove player).
 * @param config - The game configuration (read-only).
 */
export type OnLeaveFn<T, C> = (playerId: string, state: T, config: C) => void;

// =============================================================================
// Game Definition
// =============================================================================

/**
 * Everything a developer defines for their game.
 * This is the complete game definition that can be split into
 * ServerDefinition and ClientDefinition.
 *
 * @typeParam S - The state schema type.
 * @typeParam I - The input schema type.
 * @typeParam C - The config type (plain TypeScript type, no schema required).
 * @typeParam RenderContext - The rendering context type.
 */
export interface GameDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The schema defining the game state structure.
   */
  schema: S;

  /**
   * The schema defining player input structure.
   */
  inputSchema: I;

  /**
   * Creates the initial game state from configuration.
   * Used by the server to initialize the game.
   * @param config - The game configuration.
   * @returns The initial game state.
   */
  createInitialState: (config: C) => Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>, C>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<Infer<S>, RenderContext, C>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<Infer<S>, C>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<Infer<S>, C>;
}

// =============================================================================
// Server Definition
// =============================================================================

/**
 * The subset of GameDefinition needed for the server.
 * Contains simulation logic but no rendering.
 *
 * @typeParam S - The state schema type.
 * @typeParam I - The input schema type.
 * @typeParam C - The config type.
 */
export interface ServerDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C
> {
  /**
   * The schema defining the game state structure.
   */
  schema: S;

  /**
   * The schema defining player input structure.
   */
  inputSchema: I;

  /**
   * Creates the initial game state from configuration.
   * @param config - The game configuration.
   * @returns The initial game state.
   */
  createInitialState: (config: C) => Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>, C>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<Infer<S>, C>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<Infer<S>, C>;
}

// =============================================================================
// Client Definition
// =============================================================================

/**
 * The subset of GameDefinition needed for the client.
 * Contains simulation and rendering logic.
 *
 * The client does not need `createInitialState` because it receives
 * the initial state from the server upon connecting.
 *
 * @typeParam S - The state schema type.
 * @typeParam I - The input schema type.
 * @typeParam C - The config type.
 * @typeParam RenderContext - The rendering context type.
 */
export interface ClientDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The schema defining the game state structure.
   */
  schema: S;

  /**
   * The schema defining player input structure.
   */
  inputSchema: I;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>, C>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<Infer<S>, RenderContext, C>;
}

// =============================================================================
// defineGame Helper
// =============================================================================

/**
 * Helper function to define a game with full type inference.
 * Eliminates the need to specify generic type parameters manually.
 *
 * Config is a plain TypeScript type — use any validation library you prefer
 * (Zod, io-ts, or just TypeScript types). Config is passed to the server
 * and client via HTTP/JSON before the game starts.
 *
 * @example
 * ```ts
 * // Define your config type however you like
 * type Config = { mapSize: number; playerSpeed: number };
 *
 * const game = defineGame({
 *   schema: myStateSchema,
 *   inputSchema: myInputSchema,
 *   createInitialState(config: Config) {
 *     return { width: config.mapSize, players: new Map() };
 *   },
 *   tick(tick, state, inputs, config) {
 *     // state, inputs, and config are fully typed
 *   },
 *   render(playerId, state, ctx: CanvasRenderingContext2D, config) {
 *     // state, ctx, and config are fully typed
 *   },
 *   onJoin(playerId, state, config) { ... },
 *   onLeave(playerId, state, config) { ... },
 * });
 * ```
 */
export function defineGame<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(
  definition: GameDefinition<S, I, C, RenderContext>
): GameDefinition<S, I, C, RenderContext> {
  return definition;
}
