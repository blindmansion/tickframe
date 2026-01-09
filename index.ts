/**
 * Example usages of the tickframe library.
 * Demonstrates the developer experience and type safety.
 */

import {
  defineGame,
  schema,
  number,
  string,
  boolean,
  array,
  lerp,
  type Infer,
  type GameDefinition,
} from "./tickframe";

// =============================================================================
// Example 1: Simple Game Definition
// =============================================================================

// Define schemas - these drive all the type inference
const playerSchema = schema({
  id: string(),
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  score: number(),
});

const gameStateSchema = schema({
  tick: number(),
  players: array(playerSchema),
  gameOver: boolean(),
});

const inputSchema = schema({
  dx: number(),
  dy: number(),
  shoot: boolean(),
});

// Config is now a schema too!
const configSchema = schema({
  maxPlayers: number(),
  mapSize: number(),
});

// Define config type inline in createInitialState
// RenderContext type is inferred from the render function's ctx parameter
const simpleGame = defineGame({
  schema: gameStateSchema,
  inputSchema,
  configSchema,

  // Config type is inferred from configSchema
  createInitialState(config) {
    return {
      tick: 0,
      players: [],
      gameOver: false,
    };
  },

  // state is fully typed as { tick: number; players: {...}[]; gameOver: boolean }
  // inputs is fully typed as PlayerInput<{ dx: number; dy: number; shoot: boolean }>[]
  // config is fully typed as { maxPlayers: number; mapSize: number }
  tick(tick, state, inputs, config) {
    state.tick = tick;

    for (const { playerId, input } of inputs) {
      const player = state.players.find((p) => p.id === playerId);
      if (player) {
        player.x += input.dx;
        player.y += input.dy;

        // ✅ These work - correct property access
        player.score += 1;
        const shooting = input.shoot;

        // ❌ UNCOMMENT TO SEE TYPE ERRORS:
        // player.z = 10;              // Error: Property 'z' does not exist
        // player.x = "hello";         // Error: Type 'string' is not assignable to type 'number'
        // input.jump;                 // Error: Property 'jump' does not exist
      }
    }

    // ✅ Config is available and typed
    if (state.players.length > config.maxPlayers) {
      state.gameOver = true;
    }

    // ❌ UNCOMMENT TO SEE TYPE ERRORS:
    // state.winner = "alice";         // Error: Property 'winner' does not exist
    // state.gameOver = "yes";         // Error: Type 'string' is not assignable to type 'boolean'
    // config.invalidProp;             // Error: Property 'invalidProp' does not exist
  },

  // ctx type is inferred from this parameter annotation
  render(state, ctx: CanvasRenderingContext2D, config) {
    ctx.clearRect(0, 0, config.mapSize, config.mapSize);

    for (const player of state.players) {
      // ✅ Full autocomplete on player properties
      ctx.fillRect(player.x, player.y, 20, 20);
      ctx.fillText(`Score: ${player.score}`, player.x, player.y - 10);

      // ❌ UNCOMMENT TO SEE TYPE ERROR:
      // player.health;                // Error: Property 'health' does not exist
    }
  },

  onJoin(playerId, state, config) {
    if (state.players.length < config.maxPlayers) {
      state.players.push({
        id: playerId,
        x: 0,
        y: 0,
        score: 0,
      });
    }

    // ❌ UNCOMMENT TO SEE TYPE ERROR:
    // state.players.push({ id: playerId, x: 0 }); // Error: missing y, score
  },

  onLeave(playerId, state, _config) {
    const idx = state.players.findIndex((p) => p.id === playerId);
    if (idx !== -1) state.players.splice(idx, 1);
  },
});

// =============================================================================
// Example 2: Minimal Game (no config needed)
// =============================================================================

const counterSchema = schema({
  count: number(),
});

const incrementSchema = schema({
  amount: number(),
});

// Empty config schema for games that don't need config
const emptyConfigSchema = schema({});

const minimalGame = defineGame({
  schema: counterSchema,
  inputSchema: incrementSchema,
  configSchema: emptyConfigSchema,

  createInitialState(_config) {
    return { count: 0 };
  },

  tick(_tick, state, inputs, _config) {
    for (const { input } of inputs) {
      state.count += input.amount;
    }
  },

  // Use a simple render context type
  render(state, ctx: { log: (msg: string) => void }, _config) {
    ctx.log(`Count: ${state.count}`);
  },

  onJoin(_playerId, _state, _config) {},
  onLeave(_playerId, _state, _config) {},
});

// =============================================================================
// Example 3: createInitialState uses config
// =============================================================================

const gridSchema = schema({
  width: number(),
  height: number(),
  cells: array(boolean()),
});

const toggleSchema = schema({
  cellIndex: number(),
});

const gridConfigSchema = schema({
  width: number(),
  height: number(),
});

const configDrivenGame = defineGame({
  schema: gridSchema,
  inputSchema: toggleSchema,
  configSchema: gridConfigSchema,

  // Config drives initial state creation
  createInitialState(config) {
    const cells = new Array(config.width * config.height).fill(false);
    return {
      width: config.width,
      height: config.height,
      cells,
    };
  },

  tick(_tick, state, inputs, _config) {
    for (const { input } of inputs) {
      if (input.cellIndex >= 0 && input.cellIndex < state.cells.length) {
        state.cells[input.cellIndex] = !state.cells[input.cellIndex];
      }
    }
  },

  render(state, ctx: CanvasRenderingContext2D, _config) {
    const cellSize = 20;
    for (let y = 0; y < state.height; y++) {
      for (let x = 0; x < state.width; x++) {
        const idx = y * state.width + x;
        ctx.fillStyle = state.cells[idx] ? "#000" : "#fff";
        ctx.fillRect(x * cellSize, y * cellSize, cellSize, cellSize);
      }
    }
  },

  onJoin(_playerId, _state, _config) {},
  onLeave(_playerId, _state, _config) {},
});

// =============================================================================
// Example 4: Building the definition object separately
// =============================================================================

// When you build the object separately, you need to annotate types on callbacks
// otherwise they become `any`. Let's see what this looks like:

// Define type aliases for cleaner annotations
type GameState = Infer<typeof gameStateSchema>;
type Input = Infer<typeof inputSchema>;
type Config = Infer<typeof configSchema>;

// Build the definition object separately
const separateDefinition = {
  schema: gameStateSchema,
  inputSchema,
  configSchema,

  createInitialState(config: Config): GameState {
    return { tick: 0, players: [], gameOver: false };
  },

  // Without annotations, state/inputs would be `any`!
  // With annotations, you get full type safety
  tick(
    tick: number,
    state: GameState,
    inputs: { playerId: string; input: Input }[],
    config: Config
  ) {
    state.tick = tick;
    for (const { input } of inputs) {
      // ✅ Fully typed - hover over `input.dx` to see `number`
      console.log(input.dx, input.dy, config.mapSize);
    }
  },

  render(state: GameState, ctx: CanvasRenderingContext2D, _config: Config) {
    // ✅ Fully typed
    console.log(state.players.length);
  },

  onJoin(playerId: string, state: GameState, config: Config) {
    if (state.players.length < config.maxPlayers) {
      state.players.push({ id: playerId, x: 0, y: 0, score: 0 });
    }
  },

  onLeave(playerId: string, state: GameState, _config: Config) {
    const idx = state.players.findIndex((p) => p.id === playerId);
    if (idx !== -1) state.players.splice(idx, 1);
  },
};

// Now pass to defineGame - hover over `separateGame` to see the full type
const separateGame = defineGame(separateDefinition);

// Alternative: Use the GameDefinition type directly on the object
// This gives you type checking AS you build the object
const typedDefinition: GameDefinition<
  typeof gameStateSchema,
  typeof inputSchema,
  typeof configSchema,
  CanvasRenderingContext2D
> = {
  schema: gameStateSchema,
  inputSchema,
  configSchema,

  createInitialState(config) {
    // config is typed as Config automatically
    return { tick: 0, players: [], gameOver: false };
  },

  tick(tick, state, inputs, config) {
    // ✅ All parameters typed automatically from the GameDefinition annotation
    state.tick = tick;
    console.log(config.maxPlayers);
  },

  render(state, ctx, _config) {
    // ✅ Both typed
    ctx.fillRect(0, 0, state.tick, 10);
  },

  onJoin(playerId, state, config) {
    if (state.players.length < config.maxPlayers) {
      state.players.push({ id: playerId, x: 0, y: 0, score: 0 });
    }
  },

  onLeave(playerId, state, _config) {
    const idx = state.players.findIndex((p) => p.id === playerId);
    if (idx !== -1) state.players.splice(idx, 1);
  },
};

// defineGame here is just for validation, types already checked above
const typedGame = defineGame(typedDefinition);

// =============================================================================
// The game definitions are ready to use with the runtime
// =============================================================================

// Export for demonstration
export { simpleGame, minimalGame, configDrivenGame, separateGame, typedGame };

// Usage with runtime would look like:
// const serverDef = toServerDefinition(simpleGame);
// const server = createServerRuntime(serverDef, transport, { maxPlayers: 4, mapSize: 1000 });
