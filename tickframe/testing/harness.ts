import type { FieldType } from "../schema";
import {
  createClientRuntime,
  createServerRuntime,
  toClientDefinition,
  toServerDefinition,
} from "../runtime/factory";
import type { ClientRuntime } from "../runtime/client";
import type { ServerRuntime } from "../runtime/server";
import type { ClientTransport, ServerTransport } from "../network/transport";
import {
  DEFAULT_RUNTIME_OPTIONS,
  type GameDefinition,
  type RuntimeOptions,
} from "../runtime/types";

// =============================================================================
// Mock Render Context
// =============================================================================

/**
 * A render context for testing that captures render output.
 * The render function can call `display(id, value)` to record what was rendered.
 */
export interface TestRenderContext<T> {
  /**
   * Record a render result for later validation.
   * @param id - Identifier for this render (e.g., entity ID, layer name)
   * @param value - The rendered value to capture
   */
  display(id: string, value: T): void;
}

/**
 * Create a test render context and its associated renders record.
 */
function createTestRenderContext<T>(): {
  context: TestRenderContext<T>;
  renders: Record<string, T>;
} {
  const renders: Record<string, T> = {};
  const context: TestRenderContext<T> = {
    display(id: string, value: T): void {
      renders[id] = value;
    },
  };
  return { context, renders };
}

// =============================================================================
// Mock Transports
// =============================================================================

type MessageHandler = (data: Uint8Array) => void;

/**
 * Mock ClientTransport for testing.
 */
class MockClientTransport implements ClientTransport {
  private handlers: MessageHandler[] = [];

  /** Called by test harness to deliver a message to this client */
  _receiveMessage(data: Uint8Array): void {
    this.handlers.forEach((h) => h(data));
  }

  /** Called when this client sends - wired to server by test harness */
  _onSend?: (data: Uint8Array) => void;

  send(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    this._onSend?.(bytes);
  }

  on(event: "message", handler: MessageHandler): void {
    if (event === "message") {
      this.handlers.push(handler);
    }
  }

  off(event: "message", handler: MessageHandler): void {
    if (event === "message") {
      const idx = this.handlers.indexOf(handler);
      if (idx !== -1) this.handlers.splice(idx, 1);
    }
  }
}

type ServerMessageHandler = (playerId: string, data: Uint8Array) => void;

/**
 * Mock ServerTransport for testing.
 */
class MockServerTransport implements ServerTransport {
  private handlers: ServerMessageHandler[] = [];

  /** Map of playerId -> client transport for sending messages */
  private clients = new Map<string, MockClientTransport>();

  /** Register a client transport */
  _registerClient(playerId: string, client: MockClientTransport): void {
    this.clients.set(playerId, client);
  }

  /** Unregister a client transport */
  _unregisterClient(playerId: string): void {
    this.clients.delete(playerId);
  }

  /** Called when a client sends a message to the server */
  _receiveMessage(playerId: string, data: Uint8Array): void {
    this.handlers.forEach((h) => h(playerId, data));
  }

  sendTo(playerId: string, data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    const client = this.clients.get(playerId);
    client?._receiveMessage(bytes);
  }

  broadcast(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    for (const client of this.clients.values()) {
      client._receiveMessage(bytes);
    }
  }

  on(event: "message", handler: ServerMessageHandler): void {
    if (event === "message") {
      this.handlers.push(handler);
    }
  }

  off(event: "message", handler: ServerMessageHandler): void {
    if (event === "message") {
      const idx = this.handlers.indexOf(handler);
      if (idx !== -1) this.handlers.splice(idx, 1);
    }
  }
}

// =============================================================================
// Test Harness
// =============================================================================

/**
 * A test client bundled with its runtime and render output.
 */
export interface TestClient<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderResult
> {
  /** The client runtime */
  runtime: ClientRuntime<S, I, C, TestRenderContext<RenderResult>>;

  /** Render results captured via TestRenderContext.display() */
  renders: Record<string, RenderResult>;

  /** Clear captured render results */
  clearRenders(): void;
}

/**
 * Result of creating a test harness.
 */
export interface TestHarness<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderResult
> {
  /** The server runtime */
  server: ServerRuntime<S, I, C>;

  /** Test clients keyed by player ID */
  clients: Record<string, TestClient<S, I, C, RenderResult>>;

  /** Trigger a player join (buffers for next server tick) */
  playerJoin(playerId: string): void;

  /** Trigger a player leave (buffers for next server tick) */
  playerLeave(playerId: string): void;
}

/**
 * Create a fully wired test harness from a GameDefinition.
 * Sets up mock transports that simulate network communication.
 *
 * Note: Clients start uninitialized and won't be ready until they receive
 * a STATE message from the server. Call `server.doTick()` to broadcast
 * state to clients before calling client methods like doTick/doRender/sendInput.
 *
 * @param game - The complete game definition (must use TestRenderContext<T>)
 * @param playerIds - Array of player IDs to create clients for
 * @param config - The game configuration passed to createInitialState
 * @param options - Optional runtime options (defaults to DEFAULT_RUNTIME_OPTIONS)
 * @returns Test harness with server and client runtimes
 */
export function createTestHarness<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderResult
>(
  game: GameDefinition<S, I, C, TestRenderContext<RenderResult>>,
  playerIds: string[],
  config: C,
  options: RuntimeOptions = DEFAULT_RUNTIME_OPTIONS
): TestHarness<S, I, C, RenderResult> {
  // Create server transport
  const serverTransport = new MockServerTransport();

  // Create server runtime
  const serverDef = toServerDefinition(game);
  const server = createServerRuntime(
    serverDef,
    serverTransport,
    config,
    options
  );

  // Create client runtimes
  const clients: Record<string, TestClient<S, I, C, RenderResult>> = {};
  const clientDef = toClientDefinition(game);

  for (const playerId of playerIds) {
    // Create client transport
    const clientTransport = new MockClientTransport();

    // Wire client -> server
    clientTransport._onSend = (data) => {
      serverTransport._receiveMessage(playerId, data);
    };

    // Register with server transport for server -> client
    serverTransport._registerClient(playerId, clientTransport);

    // Create render context for this client
    const { context: renderContext, renders } =
      createTestRenderContext<RenderResult>();

    // Create client runtime
    const runtime = createClientRuntime(
      clientDef,
      playerId,
      clientTransport,
      renderContext,
      config,
      options
    );

    clients[playerId] = {
      runtime,
      renders,
      clearRenders(): void {
        for (const key of Object.keys(renders)) {
          delete renders[key];
        }
      },
    };
  }

  return {
    server,
    clients,
    playerJoin(playerId: string): void {
      server.playerJoined(playerId);
    },
    playerLeave(playerId: string): void {
      server.playerLeft(playerId);
    },
  };
}
