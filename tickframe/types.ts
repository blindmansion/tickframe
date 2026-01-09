import type { FieldType, Infer } from "./schema";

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
 */
export type TickFn<T, I> = (
  tick: number,
  state: T,
  inputs: PlayerInput<I>[]
) => void;

/**
 * Render function called each frame.
 * @param state - The interpolated game state (read-only).
 * @param ctx - The rendering context.
 */
export type RenderFn<T, Ctx> = (state: T, ctx: Ctx) => void;

/**
 * Called when a player joins the game.
 * @param playerId - The ID of the joining player.
 * @param state - The current game state (mutate to add player).
 */
export type OnJoinFn<T> = (playerId: string, state: T) => void;

/**
 * Called when a player leaves the game.
 * @param playerId - The ID of the leaving player.
 * @param state - The current game state (mutate to remove player).
 */
export type OnLeaveFn<T> = (playerId: string, state: T) => void;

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
 * @typeParam Config - The configuration type for creating initial state.
 * @typeParam RenderContext - The rendering context type.
 */
export interface GameDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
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
   * @param config - The game configuration.
   * @returns The initial game state.
   */
  createInitialState: (config: Config) => Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<Infer<S>, RenderContext>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<Infer<S>>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<Infer<S>>;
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
 * @typeParam Config - The configuration type for creating initial state.
 */
export interface ServerDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config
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
  createInitialState: (config: Config) => Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<Infer<S>>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<Infer<S>>;
}

// =============================================================================
// Client Definition
// =============================================================================

/**
 * The subset of GameDefinition needed for the client.
 * Contains simulation and rendering logic.
 *
 * @typeParam S - The state schema type.
 * @typeParam I - The input schema type.
 * @typeParam Config - The configuration type for creating initial state.
 * @typeParam RenderContext - The rendering context type.
 */
export interface ClientDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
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
   * @param config - The game configuration.
   * @returns The initial game state.
   */
  createInitialState: (config: Config) => Infer<S>;

  /**
   * The tick function called each simulation step.
   */
  tick: TickFn<Infer<S>, Infer<I>>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<Infer<S>, RenderContext>;
}

// =============================================================================
// defineGame Helper
// =============================================================================

/**
 * Helper function to define a game with full type inference.
 * Eliminates the need to specify generic type parameters manually.
 *
 * @example
 * ```ts
 * const game = defineGame({
 *   schema: myStateSchema,
 *   inputSchema: myInputSchema,
 *   createInitialState(config: { mapSize: number }) {
 *     return { width: config.mapSize, players: [] };
 *   },
 *   tick(tick, state, inputs) {
 *     // state and inputs are fully typed
 *   },
 *   render(state, ctx: CanvasRenderingContext2D) {
 *     // state and ctx are fully typed
 *   },
 *   onJoin(playerId, state) { ... },
 *   onLeave(playerId, state) { ... },
 * });
 * ```
 */
export function defineGame<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
  RenderContext
>(
  definition: GameDefinition<S, I, Config, RenderContext>
): GameDefinition<S, I, Config, RenderContext> {
  return definition;
}
