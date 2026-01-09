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
  RenderContext
>(game: GameDefinition<S, I, RenderContext>): ServerDefinition<S, I> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    initialState: game.initialState,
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
  RenderContext
>(
  game: GameDefinition<S, I, RenderContext>
): ClientDefinition<S, I, RenderContext> {
  return {
    schema: game.schema,
    inputSchema: game.inputSchema,
    initialState: game.initialState,
    tick: game.tick,
    render: game.render,
  };
}

// =============================================================================
// Runtime Factories
// =============================================================================

/**
 * Create a ServerRuntime from a ServerDefinition and transport.
 */
export function createServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>
>(
  definition: ServerDefinition<S, I>,
  transport: ServerTransport
): ServerRuntime<S, I> {
  return new ServerRuntime({
    ...definition,
    transport,
  });
}

/**
 * Create a ClientRuntime from a ClientDefinition plus client-specific options.
 */
export function createClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
>(
  definition: ClientDefinition<S, I, RenderContext>,
  playerId: string,
  transport: ClientTransport,
  renderContext: RenderContext
): ClientRuntime<S, I, RenderContext> {
  return new ClientRuntime({
    ...definition,
    playerId,
    transport,
    renderContext,
  });
}
