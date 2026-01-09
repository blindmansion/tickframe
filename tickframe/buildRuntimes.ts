import type { FieldType } from "./schema";
import { ClientRuntime } from "./clientRuntime";
import { ServerRuntime } from "./serverRuntime";
import type { ClientTransport, ServerTransport } from "./transport";
import type { ClientBundle, DeveloperBundle, ServerBundle } from "./types";

// =============================================================================
// Bundle Extraction
// =============================================================================

/**
 * Extract the ServerBundle from a DeveloperBundle.
 */
export function toServerBundle<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
>(bundle: DeveloperBundle<S, I, RenderContext>): ServerBundle<S, I> {
  return {
    schema: bundle.schema,
    inputSchema: bundle.inputSchema,
    initialState: bundle.initialState,
    tick: bundle.tick,
    onJoin: bundle.onJoin,
    onLeave: bundle.onLeave,
  };
}

/**
 * Extract the ClientBundle from a DeveloperBundle.
 */
export function toClientBundle<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
>(
  bundle: DeveloperBundle<S, I, RenderContext>
): ClientBundle<S, I, RenderContext> {
  return {
    schema: bundle.schema,
    inputSchema: bundle.inputSchema,
    initialState: bundle.initialState,
    tick: bundle.tick,
    render: bundle.render,
  };
}

// =============================================================================
// Runtime Factories
// =============================================================================

/**
 * Create a ServerRuntime from a ServerBundle and transport.
 */
export function createServerRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>
>(bundle: ServerBundle<S, I>, transport: ServerTransport): ServerRuntime<S, I> {
  return new ServerRuntime({
    ...bundle,
    transport,
  });
}

/**
 * Create a ClientRuntime from a ClientBundle plus client-specific options.
 */
export function createClientRuntime<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderContext
>(
  bundle: ClientBundle<S, I, RenderContext>,
  playerId: string,
  transport: ClientTransport,
  renderContext: RenderContext
): ClientRuntime<S, I, RenderContext> {
  return new ClientRuntime({
    ...bundle,
    playerId,
    transport,
    renderContext,
  });
}
