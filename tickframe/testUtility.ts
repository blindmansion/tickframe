import type { FieldType } from "./schema";
import { createClientRuntime, createServerRuntime } from "./buildRuntimes";
import { toClientBundle, toServerBundle } from "./buildRuntimes";
import type { ClientRuntime } from "./clientRuntime";
import type { ServerRuntime } from "./serverRuntime";
import type {
  ClientTransport,
  ClientTransportEvents,
  ServerTransport,
  ServerTransportEvents,
  TransportState,
} from "./transport";
import type { DeveloperBundle } from "./types";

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

type EventHandler<T> = T extends (...args: infer A) => void
  ? (...args: A) => void
  : never;

/**
 * Mock ClientTransport for testing.
 */
class MockClientTransport implements ClientTransport {
  state: TransportState = "open";
  private handlers: Partial<{
    [K in keyof ClientTransportEvents]: EventHandler<
      ClientTransportEvents[K]
    >[];
  }> = {};

  /** Called by test harness to deliver a message to this client */
  _receiveMessage(data: Uint8Array): void {
    this.handlers.message?.forEach((h) => h(data));
  }

  /** Called when this client sends - wired to server by test harness */
  _onSend?: (data: Uint8Array) => void;

  send(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    this._onSend?.(bytes);
  }

  close(): void {
    this.state = "closed";
    this.handlers.close?.forEach((h) => h());
  }

  on<E extends keyof ClientTransportEvents>(
    event: E,
    handler: ClientTransportEvents[E]
  ): void {
    if (!this.handlers[event]) {
      this.handlers[event] = [];
    }
    this.handlers[event]!.push(
      handler as EventHandler<ClientTransportEvents[E]>
    );
  }

  off<E extends keyof ClientTransportEvents>(
    event: E,
    handler: ClientTransportEvents[E]
  ): void {
    const list = this.handlers[event];
    if (list) {
      const idx = list.indexOf(
        handler as EventHandler<ClientTransportEvents[E]>
      );
      if (idx !== -1) list.splice(idx, 1);
    }
  }
}

/**
 * Mock ServerTransport for testing.
 */
class MockServerTransport implements ServerTransport {
  state: TransportState = "open";
  private handlers: Partial<{
    [K in keyof ServerTransportEvents]: EventHandler<
      ServerTransportEvents[K]
    >[];
  }> = {};

  /** Map of playerId -> client transport for sending messages */
  private clients = new Map<string, MockClientTransport>();

  /** Register a client transport */
  _registerClient(playerId: string, client: MockClientTransport): void {
    this.clients.set(playerId, client);
  }

  /** Called when a client sends a message to the server */
  _receiveMessage(playerId: string, data: Uint8Array): void {
    this.handlers.message?.forEach((h) => h(playerId, data));
  }

  send(data: Uint8Array | ArrayBuffer): void {
    // Send to all clients (alias for broadcast)
    this.broadcast(data);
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

  close(): void {
    this.state = "closed";
    this.handlers.close?.forEach((h) => h());
  }

  on<E extends keyof ServerTransportEvents>(
    event: E,
    handler: ServerTransportEvents[E]
  ): void {
    if (!this.handlers[event]) {
      this.handlers[event] = [];
    }
    this.handlers[event]!.push(
      handler as EventHandler<ServerTransportEvents[E]>
    );
  }

  off<E extends keyof ServerTransportEvents>(
    event: E,
    handler: ServerTransportEvents[E]
  ): void {
    const list = this.handlers[event];
    if (list) {
      const idx = list.indexOf(
        handler as EventHandler<ServerTransportEvents[E]>
      );
      if (idx !== -1) list.splice(idx, 1);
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
  RenderResult
> {
  /** The client runtime */
  runtime: ClientRuntime<S, I, TestRenderContext<RenderResult>>;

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
  RenderResult
> {
  /** The server runtime */
  server: ServerRuntime<S, I>;

  /** Test clients keyed by player ID */
  clients: Record<string, TestClient<S, I, RenderResult>>;

  /** Trigger a player join (buffers for next server tick) */
  playerJoin(playerId: string): void;
}

/**
 * Create a fully wired test harness from a DeveloperBundle.
 * Sets up mock transports that simulate network communication.
 *
 * @param bundle - The complete game definition (must use TestRenderContext<T>)
 * @param playerIds - Array of player IDs to create clients for
 * @returns Test harness with server and client runtimes
 */
export function createTestHarness<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  RenderResult
>(
  bundle: DeveloperBundle<S, I, TestRenderContext<RenderResult>>,
  playerIds: string[]
): TestHarness<S, I, RenderResult> {
  // Create server transport
  const serverTransport = new MockServerTransport();

  // Create server runtime
  const serverBundle = toServerBundle(bundle);
  const server = createServerRuntime(serverBundle, serverTransport);

  // Create client runtimes
  const clients: Record<string, TestClient<S, I, RenderResult>> = {};
  const clientBundle = toClientBundle(bundle);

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
      clientBundle,
      playerId,
      clientTransport,
      renderContext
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
  };
}
