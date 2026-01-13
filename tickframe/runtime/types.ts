import type {
  ApplyInputView,
  FieldType,
  Infer,
  RenderView,
  Schema,
  TickView,
} from "../schema";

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
  tickRate: 10,
};

// =============================================================================
// Callback Types
// =============================================================================

/**
 * A player's input for a given tick.
 * Used internally by the runtime to gather inputs from buffers.
 */
export interface PlayerInput<I> {
  playerId: string;
  input: I;
}

/**
 * Apply input function called for each player input before the tick.
 * This is where client-authoritative state (marked with `.clientAuth()`) is updated.
 *
 * @param playerId - The ID of the player whose input is being applied.
 * @param input - The player's input for this tick.
 * @param state - The game state with ApplyInputView (only clientAuth fields are mutable).
 * @param config - The game configuration (read-only).
 */
export type ApplyInputFn<S extends AnySchema, I, C> = (
  playerId: string,
  input: I,
  state: ApplyInputView<S>,
  config: C
) => void;

/**
 * Tick function called each simulation step, after all inputs have been applied.
 * This is where server-authoritative game logic runs.
 *
 * @param tick - The current tick number (0-indexed).
 * @param state - The game state with TickView (all fields mutable except clientAuth).
 * @param config - The game configuration (read-only).
 */
export type TickFn<S extends AnySchema, C> = (
  tick: number,
  state: TickView<S>,
  config: C
) => void;

/**
 * Render function called each frame.
 * @param playerId - The local player's ID.
 * @param state - The interpolated game state with RenderView (only renderOnly fields mutable).
 * @param ctx - The rendering context.
 * @param config - The game configuration (read-only).
 */
export type RenderFn<S extends AnySchema, Ctx, C> = (
  playerId: string,
  state: RenderView<S>,
  ctx: Ctx,
  config: C
) => void;

/**
 * Transform raw browser input into game input.
 * Called in the browser before sending input to the server.
 * Use this to convert screen coordinates to world coordinates, calculate aim angles, etc.
 *
 * @param raw - The raw input from the browser (type is unknown, cast as needed).
 * @param state - The current game state with RenderView (read-only for input calculation).
 * @param playerId - The local player's ID.
 * @param ctx - The rendering context (for access to canvas dimensions, etc.).
 * @param config - The game configuration (read-only).
 * @returns The transformed input matching the game's input schema.
 */
export type TransformInputFn<S extends AnySchema, I, Ctx, C> = (
  raw: unknown,
  state: RenderView<S>,
  playerId: string,
  ctx: Ctx,
  config: C
) => I;

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

/**
 * Called when a player joins the game.
 * @param playerId - The ID of the joining player.
 * @param state - The current game state with TickView (mutate to add player).
 * @param config - The game configuration (read-only).
 */
export type OnJoinFn<S extends AnySchema, C> = (
  playerId: string,
  state: TickView<S>,
  config: C
) => void;

/**
 * Called when a player leaves the game.
 * @param playerId - The ID of the leaving player.
 * @param state - The current game state with TickView (mutate to remove player).
 * @param config - The game configuration (read-only).
 */
export type OnLeaveFn<S extends AnySchema, C> = (
  playerId: string,
  state: TickView<S>,
  config: C
) => void;

// =============================================================================
// Game Definition
// =============================================================================

/**
 * Everything a developer defines for their game.
 * This is the complete game definition that can be split into
 * ServerDefinition and ClientDefinition.
 *
 * @typeParam S - The state schema type (must be a Schema for view types).
 * @typeParam I - The input schema type.
 * @typeParam C - The config type (plain TypeScript type, no schema required).
 * @typeParam RenderContext - The rendering context type.
 */
export interface GameDefinition<
  S extends AnySchema,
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
   * Apply a player's input to the game state.
   * Called for each player input before the tick function.
   * Only clientAuth fields are mutable in the state view.
   */
  applyInput: ApplyInputFn<S, Infer<I>, C>;

  /**
   * The tick function called each simulation step.
   * Called after all inputs have been applied.
   */
  tick: TickFn<S, C>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<S, RenderContext, C>;

  /**
   * Optional function to transform raw browser input into game input.
   * Called in the browser before sending input to the server.
   * If not provided, the raw input from onInput is used directly.
   */
  transformInput?: TransformInputFn<S, Infer<I>, RenderContext, C>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<S, C>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<S, C>;
}

// =============================================================================
// Server Definition
// =============================================================================

/**
 * The subset of GameDefinition needed for the server.
 * Contains simulation logic but no rendering.
 *
 * @typeParam S - The state schema type (must be a Schema for view types).
 * @typeParam I - The input schema type.
 * @typeParam C - The config type.
 */
export interface ServerDefinition<
  S extends AnySchema,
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
   * Apply a player's input to the game state.
   * Called for each player input before the tick function.
   */
  applyInput: ApplyInputFn<S, Infer<I>, C>;

  /**
   * The tick function called each simulation step.
   * Called after all inputs have been applied.
   */
  tick: TickFn<S, C>;

  /**
   * Called when a player joins the game.
   */
  onJoin: OnJoinFn<S, C>;

  /**
   * Called when a player leaves the game.
   */
  onLeave: OnLeaveFn<S, C>;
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
 * @typeParam S - The state schema type (must be a Schema for view types).
 * @typeParam I - The input schema type.
 * @typeParam C - The config type.
 * @typeParam RenderContext - The rendering context type.
 */
export interface ClientDefinition<
  S extends AnySchema,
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
   * Apply a player's input to the game state.
   * Called for each player input before the tick function.
   */
  applyInput: ApplyInputFn<S, Infer<I>, C>;

  /**
   * The tick function called each simulation step.
   * Called after all inputs have been applied.
   */
  tick: TickFn<S, C>;

  /**
   * The render function called each frame.
   */
  render: RenderFn<S, RenderContext, C>;

  /**
   * Optional function to transform raw browser input into game input.
   * Called in the browser before sending input to the server.
   * If not provided, the raw input from onInput is used directly.
   */
  transformInput?: TransformInputFn<S, Infer<I>, RenderContext, C>;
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
 *   applyInput(playerId, input, state) {
 *     // state is ApplyInputView - only clientAuth fields are mutable
 *     const player = state.players.get(playerId);
 *     if (player) player.lookAngle = input.aimAngle;
 *   },
 *   tick(tick, state, config) {
 *     // state is TickView - all fields mutable except clientAuth
 *   },
 *   render(playerId, state, ctx: CanvasRenderingContext2D, config) {
 *     // state is RenderView - only renderOnly fields mutable
 *   },
 *   onJoin(playerId, state, config) { ... },
 *   onLeave(playerId, state, config) { ... },
 * });
 * ```
 */
export function defineGame<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(
  definition: GameDefinition<S, I, C, RenderContext>
): GameDefinition<S, I, C, RenderContext> {
  return definition;
}
