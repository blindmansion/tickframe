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

  /** Currently connected clients keyed by player ID */
  clients: Record<string, TestClient<S, I, C, RenderResult>>;

  /**
   * Simulate a client connecting to the server.
   *
   * This performs the full connection sequence:
   * 1. Creates client transport and wires it to server
   * 2. Calls server.playerJoined() to buffer the join
   * 3. Creates client runtime (uninitialized until server broadcasts state)
   *
   * The client won't be ready until server.doTick() broadcasts state.
   *
   * @param playerId - The ID for this player
   * @returns The test client wrapper
   * @throws Error if player is already connected
   */
  connect(playerId: string): TestClient<S, I, C, RenderResult>;

  /**
   * Simulate a client disconnecting from the server.
   *
   * This performs the full disconnection sequence:
   * 1. Calls server.playerLeft() to buffer the leave
   * 2. Unwires and removes the client transport
   * 3. Removes the client from harness.clients
   *
   * @param playerId - The ID of the player to disconnect
   * @throws Error if player is not connected
   */
  disconnect(playerId: string): void;
}

/**
 * Create a test harness from a GameDefinition.
 *
 * The harness starts with only the server running. Use `connect()` to add
 * clients dynamically during tests, simulating realistic connection flow.
 *
 * @example
 * ```ts
 * const harness = createTestHarness(game, config);
 *
 * // Server runs for a bit
 * harness.server.doTick();
 *
 * // Alice connects mid-game
 * const alice = harness.connect("alice");
 * harness.server.doTick(); // Processes join, broadcasts state
 *
 * // Now alice is ready
 * expect(alice.runtime.isReady).toBe(true);
 *
 * // Bob joins later
 * const bob = harness.connect("bob");
 * harness.server.doTick();
 *
 * // Alice disconnects
 * harness.disconnect("alice");
 * harness.server.doTick(); // Processes leave
 * ```
 *
 * @param game - The complete game definition (must use TestRenderContext<T>)
 * @param config - The game configuration passed to createInitialState
 * @param options - Optional runtime options (defaults to DEFAULT_RUNTIME_OPTIONS)
 * @returns Test harness with server and dynamic client management
 */
export function createTestHarness<
  S extends FieldType<unknown>,
  I extends FieldType<unknown>,
  C,
  RenderResult
>(
  game: GameDefinition<S, I, C, TestRenderContext<RenderResult>>,
  config: C,
  options: RuntimeOptions = DEFAULT_RUNTIME_OPTIONS
): TestHarness<S, I, C, RenderResult> {
  // Create server transport
  const serverTransport = new MockServerTransport();

  // Create server runtime
  const serverDef = toServerDefinition(game);
  const clientDef = toClientDefinition(game);

  const server = createServerRuntime(serverDef, serverTransport, config, options);

  // Connected clients
  const clients: Record<string, TestClient<S, I, C, RenderResult>> = {};

  // Track transports for cleanup on disconnect
  const clientTransports = new Map<string, MockClientTransport>();

  return {
    server,
    clients,

    connect(playerId: string): TestClient<S, I, C, RenderResult> {
      if (clients[playerId]) {
        throw new Error(`Player "${playerId}" is already connected`);
      }

      // Create and wire transport
      const clientTransport = new MockClientTransport();
      clientTransport._onSend = (data) => {
        serverTransport._receiveMessage(playerId, data);
      };
      serverTransport._registerClient(playerId, clientTransport);
      clientTransports.set(playerId, clientTransport);

      // Notify server of join (buffered until next tick)
      server.playerJoined(playerId);

      // Create render context for this client
      const { context: renderContext, renders } =
        createTestRenderContext<RenderResult>();

      // Create client runtime (uninitialized until first STATE)
      const runtime = createClientRuntime(
        clientDef,
        playerId,
        clientTransport,
        renderContext,
        config,
        options
      );

      const testClient: TestClient<S, I, C, RenderResult> = {
        runtime,
        renders,
        clearRenders(): void {
          for (const key of Object.keys(renders)) {
            delete renders[key];
          }
        },
      };

      clients[playerId] = testClient;
      return testClient;
    },

    disconnect(playerId: string): void {
      const client = clients[playerId];
      if (!client) {
        throw new Error(`Player "${playerId}" is not connected`);
      }

      // Notify server of leave (buffered until next tick)
      server.playerLeft(playerId);

      // Unwire transport
      const transport = clientTransports.get(playerId);
      if (transport) {
        serverTransport._unregisterClient(playerId);
        clientTransports.delete(playerId);
      }

      // Remove from clients
      delete clients[playerId];
    },
  };
}
