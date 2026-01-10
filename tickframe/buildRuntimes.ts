import type { FieldType, Infer } from "./schema";
import { ClientRuntime } from "./clientRuntime";
import { ServerRuntime } from "./serverRuntime";
import type { ClientTransport, ServerTransport } from "./transport";
import type {
  ClientDefinition,
  GameDefinition,
  RuntimeOptions,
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
  C extends FieldType<unknown>,
  RenderContext
>(game: GameDefinition<S, I, C, RenderContext>): ServerDefinition<S, I, C> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    configSchema: game.configSchema,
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
  C extends FieldType<unknown>,
  RenderContext
>(
  game: GameDefinition<S, I, C, RenderContext>
): ClientDefinition<S, I, C, RenderContext> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    configSchema: game.configSchema,
    createInitialState: game.createInitialState,
    tick: game.tick,
    render: game.render,
  };
}

// =============================================================================
// Runtime Factories
// =============================================================================

/**
 * Create a ServerRuntime from a ServerDefinition, transport, config, and options.
 */
export function createServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>
>(
  definition: ServerDefinition<S, I, C>,
  transport: ServerTransport,
  config: Infer<C>,
  options: RuntimeOptions
): ServerRuntime<S, I, C> {
  // Validate config against schema
  definition.configSchema.assertValid(config);

  const initialState = definition.createInitialState(config);
  return new ServerRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    configSchema: definition.configSchema,
    config,
    initialState,
    tick: definition.tick,
    onJoin: definition.onJoin,
    onLeave: definition.onLeave,
    transport,
    options,
  });
}

/**
 * Create a ClientRuntime from a ClientDefinition plus client-specific parameters.
 */
export function createClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C extends FieldType<unknown>,
  RenderContext
>(
  definition: ClientDefinition<S, I, C, RenderContext>,
  playerId: string,
  transport: ClientTransport,
  renderContext: RenderContext,
  config: Infer<C>,
  options: RuntimeOptions
): ClientRuntime<S, I, C, RenderContext> {
  // Validate config against schema
  definition.configSchema.assertValid(config);

  const initialState = definition.createInitialState(config);
  return new ClientRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    configSchema: definition.configSchema,
    config,
    initialState,
    tick: definition.tick,
    render: definition.render,
    playerId,
    transport,
    renderContext,
    options,
  });
}
