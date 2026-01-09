import type { FieldType } from "./schema";
import { ClientRuntime } from "./clientRuntime";
import { ServerRuntime } from "./serverRuntime";
import type { ClientTransport, ServerTransport } from "./transport";
import type {
  ClientDefinition,
  GameDefinition,
  ServerDefinition,
} from "./types";

// =============================================================================
// Definition Extraction
// =============================================================================

/**
 * Extract the ServerDefinition from a GameDefinition.
 */
export function toServerDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
  RenderContext
>(
  game: GameDefinition<S, I, Config, RenderContext>
): ServerDefinition<S, I, Config> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    createInitialState: game.createInitialState,
    tick: game.tick,
    onJoin: game.onJoin,
    onLeave: game.onLeave,
  };
}

/**
 * Extract the ClientDefinition from a GameDefinition.
 */
export function toClientDefinition<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
  RenderContext
>(
  game: GameDefinition<S, I, Config, RenderContext>
): ClientDefinition<S, I, Config, RenderContext> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    createInitialState: game.createInitialState,
    tick: game.tick,
    render: game.render,
  };
}

// =============================================================================
// Runtime Factories
// =============================================================================

/**
 * Create a ServerRuntime from a ServerDefinition, transport, and config.
 */
export function createServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config
>(
  definition: ServerDefinition<S, I, Config>,
  transport: ServerTransport,
  config: Config
): ServerRuntime<S, I> {
  const initialState = definition.createInitialState(config);
  return new ServerRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    initialState,
    tick: definition.tick,
    onJoin: definition.onJoin,
    onLeave: definition.onLeave,
    transport,
  });
}

/**
 * Create a ClientRuntime from a ClientDefinition plus client-specific options.
 */
export function createClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  Config,
  RenderContext
>(
  definition: ClientDefinition<S, I, Config, RenderContext>,
  playerId: string,
  transport: ClientTransport,
  renderContext: RenderContext,
  config: Config
): ClientRuntime<S, I, RenderContext> {
  const initialState = definition.createInitialState(config);
  return new ClientRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    initialState,
    tick: definition.tick,
    render: definition.render,
    playerId,
    transport,
    renderContext,
  });
}
