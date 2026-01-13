import type { FieldType, Infer, Schema } from "../schema";
import { ClientRuntime } from "./client";
import { ServerRuntime } from "./server";
import type { ClientTransport, ServerTransport } from "../network/transport";
import type {
  ClientDefinition,
  GameDefinition,
  RuntimeOptions,
  ServerDefinition,
} from "./types";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Definition Extraction
// =============================================================================

/**
 * Extract the ServerDefinition from a GameDefinition.
 */
export function toServerDefinition<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(game: GameDefinition<S, I, C, RenderContext>): ServerDefinition<S, I, C> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    createInitialState: game.createInitialState,
    applyInput: game.applyInput,
    tick: game.tick,
    onJoin: game.onJoin,
    onLeave: game.onLeave,
  };
}

/**
 * Extract the ClientDefinition from a GameDefinition.
 * Note: The client does not need createInitialState as it receives
 * the initial state from the server.
 */
export function toClientDefinition<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(
  game: GameDefinition<S, I, C, RenderContext>
): ClientDefinition<S, I, C, RenderContext> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    applyInput: game.applyInput,
    tick: game.tick,
    render: game.render,
    transformInput: game.transformInput,
  };
}

// =============================================================================
// Runtime Factories
// =============================================================================

/**
 * Create a ServerRuntime from a ServerDefinition, transport, config, and options.
 *
 * The server creates the initial state from the config and manages the
 * authoritative game simulation.
 */
export function createServerRuntime<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C
>(
  definition: ServerDefinition<S, I, C>,
  transport: ServerTransport,
  config: C,
  options: RuntimeOptions
): ServerRuntime<S, I, C> {
  const initialState = definition.createInitialState(config);
  return new ServerRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    config,
    initialState,
    applyInput: definition.applyInput,
    tick: definition.tick,
    onJoin: definition.onJoin,
    onLeave: definition.onLeave,
    transport,
    options,
  });
}

/**
 * Create a ClientRuntime from a ClientDefinition plus client-specific parameters.
 *
 * The client does not receive initial state here — it waits for the first
 * STATE message from the server to initialize. This enables mid-game joining.
 *
 * Config should be obtained from the platform (via HTTP) before connecting.
 */
export function createClientRuntime<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(
  definition: ClientDefinition<S, I, C, RenderContext>,
  playerId: string,
  transport: ClientTransport,
  renderContext: RenderContext,
  config: C,
  options: RuntimeOptions
): ClientRuntime<S, I, C, RenderContext> {
  return new ClientRuntime({
    schema: definition.schema,
    inputSchema: definition.inputSchema,
    config,
    applyInput: definition.applyInput,
    tick: definition.tick,
    render: definition.render,
    transformInput: definition.transformInput,
    playerId,
    transport,
    renderContext,
    options,
  });
}
