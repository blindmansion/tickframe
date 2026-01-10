import type { ServerTransport } from "../network/transport";

// =============================================================================
// WebSocket Server Transport
// =============================================================================

/**
 * Options for sending data to a player.
 */
export interface WebSocketSend {
  /**
   * Send binary data to the client.
   * The implementation should handle ArrayBuffer/Uint8Array conversion as needed.
   */
  (data: Uint8Array | ArrayBuffer): void;
}

/**
 * A connection registry that tracks active player connections.
 *
 * This interface allows WebSocketServerTransport to work with any WebSocket
 * library (ws, Bun, Deno, uWebSockets.js, etc.) by decoupling connection
 * management from the transport itself.
 *
 * @example
 * ```ts
 * // With Bun's WebSocket server
 * const connections = new Map<string, ServerWebSocket>();
 *
 * const transport = new WebSocketServerTransport({
 *   getConnection: (playerId) => {
 *     const ws = connections.get(playerId);
 *     return ws ? (data) => ws.send(data) : undefined;
 *   },
 *   getAllPlayerIds: () => Array.from(connections.keys()),
 * });
 *
 * // In your WebSocket handlers
 * server.websocket({
 *   open(ws) {
 *     const playerId = ws.data.playerId;
 *     connections.set(playerId, ws);
 *     transport.notifyMessage(playerId, data); // or via onMessage
 *   },
 *   message(ws, data) {
 *     transport.notifyMessage(ws.data.playerId, new Uint8Array(data));
 *   },
 *   close(ws) {
 *     connections.delete(ws.data.playerId);
 *   },
 * });
 * ```
 */
export interface ConnectionRegistry {
  /**
   * Get a send function for a specific player.
   * Returns undefined if the player is not connected.
   */
  getConnection(playerId: string): WebSocketSend | undefined;

  /**
   * Get all currently connected player IDs.
   */
  getAllPlayerIds(): string[];
}

/**
 * A ServerTransport implementation that works with any WebSocket library.
 *
 * Rather than wrapping a specific WebSocket server implementation, this
 * transport uses a ConnectionRegistry to abstract over different libraries.
 * You provide functions to get connections and list players, and call
 * `notifyMessage()` when messages arrive.
 *
 * @example
 * ```ts
 * // Simple Map-based registry
 * const connections = new Map<string, (data: Uint8Array) => void>();
 *
 * const transport = new WebSocketServerTransport({
 *   getConnection: (id) => connections.get(id),
 *   getAllPlayerIds: () => [...connections.keys()],
 * });
 *
 * // Create runtime
 * const runtime = createServerRuntime(def, transport, config, options);
 *
 * // When a client connects (in your WS handler)
 * connections.set(playerId, (data) => ws.send(data));
 * runtime.playerJoined(playerId);
 *
 * // When a message arrives
 * transport.notifyMessage(playerId, new Uint8Array(data));
 *
 * // When a client disconnects
 * connections.delete(playerId);
 * runtime.playerLeft(playerId);
 * ```
 */
export class WebSocketServerTransport implements ServerTransport {
  private readonly registry: ConnectionRegistry;
  private readonly handlers: Set<
    (playerId: string, data: Uint8Array) => void
  > = new Set();

  /**
   * Create a new WebSocketServerTransport.
   *
   * @param registry - The connection registry for looking up player connections.
   */
  constructor(registry: ConnectionRegistry) {
    this.registry = registry;
  }

  /**
   * Notify the transport that a message was received from a player.
   * Call this from your WebSocket server's message handler.
   *
   * @param playerId - The ID of the player who sent the message.
   * @param data - The binary message data.
   */
  notifyMessage(playerId: string, data: Uint8Array): void {
    for (const handler of this.handlers) {
      handler(playerId, data);
    }
  }

  /**
   * Send binary data to a specific player.
   *
   * @param playerId - The player to send to.
   * @param data - The data to send.
   */
  sendTo(playerId: string, data: Uint8Array | ArrayBuffer): void {
    const send = this.registry.getConnection(playerId);
    if (send) {
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
      send(bytes);
    }
  }

  /**
   * Send binary data to all connected players.
   *
   * @param data - The data to send.
   */
  broadcast(data: Uint8Array | ArrayBuffer): void {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
    const playerIds = this.registry.getAllPlayerIds();

    for (const playerId of playerIds) {
      const send = this.registry.getConnection(playerId);
      if (send) {
        send(bytes);
      }
    }
  }

  /**
   * Register a message handler.
   *
   * @param event - Must be "message".
   * @param handler - Called when a message is received from a player.
   */
  on(
    event: "message",
    handler: (playerId: string, data: Uint8Array) => void
  ): void {
    if (event === "message") {
      this.handlers.add(handler);
    }
  }

  /**
   * Remove a message handler.
   *
   * @param event - Must be "message".
   * @param handler - The handler to remove.
   */
  off(
    event: "message",
    handler: (playerId: string, data: Uint8Array) => void
  ): void {
    if (event === "message") {
      this.handlers.delete(handler);
    }
  }
}

// =============================================================================
// Simple Map-Based Registry Helper
// =============================================================================

/**
 * A simple Map-based connection registry.
 *
 * This is a convenience class for the common case where you just need
 * a Map to track connections.
 *
 * @example
 * ```ts
 * const registry = new MapConnectionRegistry();
 * const transport = new WebSocketServerTransport(registry);
 *
 * // When a client connects
 * registry.register(playerId, (data) => ws.send(data));
 *
 * // When a client disconnects
 * registry.unregister(playerId);
 * ```
 */
export class MapConnectionRegistry implements ConnectionRegistry {
  private readonly connections = new Map<string, WebSocketSend>();

  /**
   * Register a player connection.
   *
   * @param playerId - The player's ID.
   * @param send - Function to send data to this player.
   */
  register(playerId: string, send: WebSocketSend): void {
    this.connections.set(playerId, send);
  }

  /**
   * Unregister a player connection.
   *
   * @param playerId - The player's ID.
   */
  unregister(playerId: string): void {
    this.connections.delete(playerId);
  }

  /**
   * Check if a player is registered.
   *
   * @param playerId - The player's ID.
   */
  has(playerId: string): boolean {
    return this.connections.has(playerId);
  }

  /**
   * Get the number of registered connections.
   */
  get size(): number {
    return this.connections.size;
  }

  // ConnectionRegistry implementation

  getConnection(playerId: string): WebSocketSend | undefined {
    return this.connections.get(playerId);
  }

  getAllPlayerIds(): string[] {
    return Array.from(this.connections.keys());
  }
}
