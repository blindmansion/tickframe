import type { FieldType, Schema } from "../schema";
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
import { ManualClock } from "../clock";
import { NetworkSimulator, INSTANT, type NetworkConditions } from "./network";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Test Harness Selection Guide
// =============================================================================
//
// This module provides two test harness factories for different testing needs:
//
// ## createTestHarness (Instant Delivery)
//
// Use when testing:
// - Game logic (tick function correctness)
// - Message encoding/decoding roundtrips
// - Player join/leave lifecycle
// - Any test where network timing doesn't matter
//
// Characteristics:
// - Messages delivered immediately when sent
// - No clock management required
// - Fastest execution, simplest setup
//
// Example:
//   const harness = createTestHarness(game, config);
//   harness.connect("alice");
//   harness.server.doTick(); // Alice immediately receives state
//
// ## createNetworkHarness (Simulated Network)
//
// Use when testing:
// - Latency compensation
// - Prediction and reconciliation
// - Packet loss recovery
// - RTT-dependent behavior (TickSynchronizer)
// - Any test where network timing matters
//
// Characteristics:
// - Messages delayed based on NetworkConditions
// - Requires ManualClock for time control
// - Supports per-player network configuration
// - Use advanceTime() or drainNetwork() to deliver messages
//
// Example:
//   const clock = new ManualClock();
//   const harness = createNetworkHarness({ game, config, clock, defaultConditions: WIFI });
//   harness.connect("alice");
//   harness.server.doTick();        // State queued but not delivered
//   harness.advanceTime(50);        // Deliver after latency
//   // or: harness.drainNetwork();  // Deliver all pending messages
//
// =============================================================================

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
// Shared Harness Utilities
// =============================================================================

/**
 * Creates a TestClient with render context and clearRenders helper.
 * Used by both createTestHarness and createNetworkHarness to avoid duplication.
 */
function createTestClient<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderResult
>(
  clientDef: ReturnType<typeof toClientDefinition<S, I, C, TestRenderContext<RenderResult>>>,
  playerId: string,
  clientTransport: ClientTransport,
  config: C,
  options: RuntimeOptions
): { runtime: ClientRuntime<S, I, C, TestRenderContext<RenderResult>>; renders: Record<string, RenderResult>; clearRenders: () => void } {
  const { context: renderContext, renders } = createTestRenderContext<RenderResult>();

  const runtime = createClientRuntime(
    clientDef,
    playerId,
    clientTransport,
    renderContext,
    config,
    options
  );

  return {
    runtime,
    renders,
    clearRenders(): void {
      for (const key of Object.keys(renders)) {
        delete renders[key];
      }
    },
  };
}

// =============================================================================
// Test Harness
// =============================================================================

/**
 * A test client bundled with its runtime and render output.
 */
export interface TestClient<
  S extends AnySchema,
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
  S extends AnySchema,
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
 * Create a test harness with instant message delivery.
 *
 * Use this harness for testing game logic, message encoding/decoding,
 * and player lifecycle — any test where network timing doesn't matter.
 * Messages are delivered immediately when sent, with no clock management required.
 *
 * For tests requiring network latency simulation, use {@link createNetworkHarness}.
 * See the module-level documentation for a detailed comparison.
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
  S extends AnySchema,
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

      // Create client using shared helper
      const testClient = createTestClient(clientDef, playerId, clientTransport, config, options);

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

// =============================================================================
// Simulated Transports (with network delay)
// =============================================================================

/**
 * A client transport that routes messages through a network simulator.
 */
class SimulatedClientTransport implements ClientTransport {
  private handlers: MessageHandler[] = [];

  /** Network simulator for outgoing messages (client → server) */
  readonly outgoing: NetworkSimulator;

  /** Called by harness when a message arrives from server */
  _receiveMessage(data: Uint8Array): void {
    this.handlers.forEach((h) => h(data));
  }

  /** Called when this client sends - routed through simulator */
  _onSend?: (data: Uint8Array) => void;

  constructor(outgoing: NetworkSimulator) {
    this.outgoing = outgoing;
  }

  send(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    // Queue in simulator instead of immediate delivery
    this.outgoing.send(bytes);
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

/**
 * A server transport that routes messages through network simulators.
 */
class SimulatedServerTransport implements ServerTransport {
  private handlers: ServerMessageHandler[] = [];

  /** Map of playerId -> client transport */
  private clients = new Map<string, SimulatedClientTransport>();

  /** Map of playerId -> simulator for server→client messages */
  private outgoingSimulators = new Map<string, NetworkSimulator>();

  /** Register a client with its incoming simulator (for server→client) */
  _registerClient(
    playerId: string,
    client: SimulatedClientTransport,
    outgoingSimulator: NetworkSimulator
  ): void {
    this.clients.set(playerId, client);
    this.outgoingSimulators.set(playerId, outgoingSimulator);
  }

  _unregisterClient(playerId: string): void {
    this.clients.delete(playerId);
    this.outgoingSimulators.delete(playerId);
  }

  /** Called when a client's outgoing message is delivered to server */
  _receiveMessage(playerId: string, data: Uint8Array): void {
    this.handlers.forEach((h) => h(playerId, data));
  }

  /** Get the outgoing simulator for a player */
  _getOutgoingSimulator(playerId: string): NetworkSimulator | undefined {
    return this.outgoingSimulators.get(playerId);
  }

  /** Get the client transport for a player */
  _getClient(playerId: string): SimulatedClientTransport | undefined {
    return this.clients.get(playerId);
  }

  /** Get all player IDs */
  _getAllPlayerIds(): string[] {
    return Array.from(this.clients.keys());
  }

  sendTo(playerId: string, data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    const simulator = this.outgoingSimulators.get(playerId);
    if (simulator) {
      // Queue in simulator instead of immediate delivery
      simulator.send(bytes, playerId);
    }
  }

  broadcast(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    for (const [playerId, simulator] of this.outgoingSimulators) {
      simulator.send(bytes, playerId);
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
// Network Test Harness
// =============================================================================

/**
 * Options for creating a network test harness.
 */
export interface NetworkTestHarnessOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderResult
> {
  /** The game definition */
  game: GameDefinition<S, I, C, TestRenderContext<RenderResult>>;

  /** The game configuration */
  config: C;

  /** Runtime options */
  options?: RuntimeOptions;

  /** Clock for time control (required for network simulation) */
  clock: ManualClock;

  /** Default network conditions for all connections */
  defaultConditions?: NetworkConditions;

  /** RNG seed for deterministic simulation */
  seed?: number;
}

/**
 * Extended test client with network controls.
 */
export interface NetworkTestClient<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderResult
> extends TestClient<S, I, C, RenderResult> {
  /** Set network conditions for messages TO the server */
  setToServerConditions(conditions: NetworkConditions): void;

  /** Set network conditions for messages FROM the server */
  setFromServerConditions(conditions: NetworkConditions): void;

  /** Get the simulator for client→server direction */
  readonly toServerSimulator: NetworkSimulator;

  /** Get the simulator for server→client direction */
  readonly fromServerSimulator: NetworkSimulator;
}

/**
 * A test harness with network simulation capabilities.
 */
export interface NetworkTestHarness<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderResult
> {
  /** The server runtime */
  server: ServerRuntime<S, I, C>;

  /** The clock for time control */
  clock: ManualClock;

  /** Currently connected clients */
  clients: Record<string, NetworkTestClient<S, I, C, RenderResult>>;

  /**
   * Connect a client with network simulation.
   */
  connect(playerId: string): NetworkTestClient<S, I, C, RenderResult>;

  /**
   * Disconnect a client.
   */
  disconnect(playerId: string): void;

  /**
   * Advance the clock and deliver all messages that are ready.
   * @param ms - Milliseconds to advance
   */
  advanceTime(ms: number): void;

  /**
   * Advance the clock until all pending messages are delivered.
   * Useful for draining the network after operations.
   */
  drainNetwork(): void;

  /**
   * Run one server tick, then advance time and deliver messages.
   * This simulates a complete tick cycle with network delays.
   */
  simulateServerTick(): void;

  /**
   * Get the total number of pending messages across all simulators.
   */
  getPendingMessageCount(): number;

  /**
   * Get combined network statistics.
   */
  getNetworkStats(): {
    messagesSent: number;
    messagesDropped: number;
    messagesDelivered: number;
  };

  /**
   * Set the default conditions for new connections.
   */
  setDefaultConditions(conditions: NetworkConditions): void;
}

/**
 * Create a test harness with network simulation.
 *
 * Use this harness for testing latency compensation, prediction/reconciliation,
 * packet loss recovery, and RTT-dependent behavior — any test where network
 * timing matters.
 *
 * For tests where network timing doesn't matter, use {@link createTestHarness}
 * for simpler setup and faster execution. See the module-level documentation
 * for a detailed comparison.
 *
 * Unlike the basic test harness, this one:
 * - Requires a ManualClock for time control
 * - Routes all messages through NetworkSimulators
 * - Allows per-player network condition configuration
 * - Provides helpers for time advancement and message delivery
 *
 * @example
 * ```ts
 * const clock = new ManualClock();
 * const harness = createNetworkHarness({
 *   game: myGame,
 *   config: {},
 *   clock,
 *   defaultConditions: WIFI,
 * });
 *
 * const alice = harness.connect("alice");
 * harness.server.doTick(); // Server broadcasts state
 * harness.advanceTime(50); // Wait for network delay
 *
 * expect(alice.runtime.isReady).toBe(true);
 * ```
 */
export function createNetworkHarness<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderResult
>(
  opts: NetworkTestHarnessOptions<S, I, C, RenderResult>
): NetworkTestHarness<S, I, C, RenderResult> {
  const {
    game,
    config,
    options = DEFAULT_RUNTIME_OPTIONS,
    clock,
    defaultConditions = INSTANT,
    seed = 12345,
  } = opts;

  // Create server transport
  const serverTransport = new SimulatedServerTransport();

  // Create server runtime
  const serverDef = toServerDefinition(game);
  const clientDef = toClientDefinition(game);
  const server = createServerRuntime(serverDef, serverTransport, config, options);

  // Track clients
  const clients: Record<string, NetworkTestClient<S, I, C, RenderResult>> = {};

  // Track simulators for flush operations
  const allSimulators: NetworkSimulator[] = [];

  // Current default conditions
  let currentDefaultConditions = defaultConditions;

  // Seed counter for unique per-connection seeds
  let seedCounter = 0;

  /**
   * Flush all simulators and deliver ready messages.
   */
  function flushAllSimulators(): void {
    // Keep flushing until no more messages are ready
    // (handles chained deliveries within same time instant)
    let anyDelivered = true;
    while (anyDelivered) {
      anyDelivered = false;

      for (const playerId of serverTransport._getAllPlayerIds()) {
        // Flush client→server
        const clientTransport = serverTransport._getClient(playerId);
        if (clientTransport) {
          const toServerMsgs = clientTransport.outgoing.flush();
          for (const msg of toServerMsgs) {
            serverTransport._receiveMessage(playerId, msg.data);
            anyDelivered = true;
          }
        }

        // Flush server→client
        const fromServerSim = serverTransport._getOutgoingSimulator(playerId);
        const client = serverTransport._getClient(playerId);
        if (fromServerSim && client) {
          const toClientMsgs = fromServerSim.flush();
          for (const msg of toClientMsgs) {
            client._receiveMessage(msg.data);
            anyDelivered = true;
          }
        }
      }
    }
  }

  const msPerTick = 1000 / options.tickRate;

  return {
    server,
    clock,
    clients,

    connect(playerId: string): NetworkTestClient<S, I, C, RenderResult> {
      if (clients[playerId]) {
        throw new Error(`Player "${playerId}" is already connected`);
      }

      // Create simulators for both directions
      const clientSeed = seed + seedCounter++;
      const toServerSimulator = new NetworkSimulator(
        clock,
        currentDefaultConditions,
        clientSeed
      );
      const fromServerSimulator = new NetworkSimulator(
        clock,
        currentDefaultConditions,
        clientSeed + 10000
      );

      allSimulators.push(toServerSimulator, fromServerSimulator);

      // Create client transport
      const clientTransport = new SimulatedClientTransport(toServerSimulator);

      // Register with server transport
      serverTransport._registerClient(
        playerId,
        clientTransport,
        fromServerSimulator
      );

      // Notify server of join
      server.playerJoined(playerId);

      // Create base client using shared helper
      const baseClient = createTestClient(clientDef, playerId, clientTransport, config, options);

      // Extend with network-specific functionality
      const testClient: NetworkTestClient<S, I, C, RenderResult> = {
        ...baseClient,
        toServerSimulator,
        fromServerSimulator,

        setToServerConditions(conditions: NetworkConditions): void {
          toServerSimulator.setConditions(conditions);
        },

        setFromServerConditions(conditions: NetworkConditions): void {
          fromServerSimulator.setConditions(conditions);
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

      server.playerLeft(playerId);
      serverTransport._unregisterClient(playerId);
      delete clients[playerId];
    },

    advanceTime(ms: number): void {
      clock.advance(ms);
      flushAllSimulators();
    },

    drainNetwork(): void {
      // Keep advancing time and flushing until all messages are delivered.
      // This handles multi-hop scenarios (e.g., ping → pong response).
      let iterations = 0;
      const maxIterations = 100; // Safety limit

      while (iterations < maxIterations) {
        // Find the next delivery time across all simulators
        let nextTime: number | undefined;
        for (const sim of allSimulators) {
          const next = sim.nextDeliveryTime();
          if (next !== undefined && (nextTime === undefined || next < nextTime)) {
            nextTime = next;
          }
        }

        // If no pending messages, we're done
        if (nextTime === undefined) {
          break;
        }

        // Advance to that time and flush
        if (nextTime > clock.now()) {
          clock.set(nextTime);
        }
        flushAllSimulators();

        iterations++;
      }
    },

    simulateServerTick(): void {
      server.doTick();
      clock.advance(msPerTick);
      flushAllSimulators();
    },

    getPendingMessageCount(): number {
      let count = 0;
      for (const sim of allSimulators) {
        count += sim.pendingCount;
      }
      return count;
    },

    getNetworkStats(): {
      messagesSent: number;
      messagesDropped: number;
      messagesDelivered: number;
    } {
      let messagesSent = 0;
      let messagesDropped = 0;
      let messagesDelivered = 0;

      for (const sim of allSimulators) {
        const stats = sim.getStats();
        messagesSent += stats.messagesSent;
        messagesDropped += stats.messagesDropped;
        messagesDelivered += stats.messagesDelivered;
      }

      return { messagesSent, messagesDropped, messagesDelivered };
    },

    setDefaultConditions(conditions: NetworkConditions): void {
      currentDefaultConditions = conditions;
    },
  };
}
