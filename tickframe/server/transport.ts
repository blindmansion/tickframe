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
  private readonly handlers: Set<(playerId: string, data: Uint8Array) => void> =
    new Set();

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

// =============================================================================
// Simulated Latency Server Transport
// =============================================================================

/**
 * Options for one direction of latency simulation.
 */
export interface DirectionalLatencyOptions {
  /**
   * Mean latency in milliseconds.
   */
  latencyMs: number;

  /**
   * Standard deviation (jitter) in milliseconds.
   * Higher values create more variable delays.
   * @default 0
   */
  jitterMs?: number;

  /**
   * Packet loss rate from 0 to 1.
   * E.g., 0.05 = 5% of packets are dropped.
   * @default 0
   */
  packetLossRate?: number;

  /**
   * Packet duplication rate from 0 to 1.
   * E.g., 0.02 = 2% of packets are sent twice.
   * @default 0
   */
  packetDuplicationRate?: number;

  /**
   * Minimum latency floor in milliseconds.
   * Generated delays are clamped to this minimum.
   * @default 0
   */
  minLatencyMs?: number;

  /**
   * Maximum latency cap in milliseconds.
   * Generated delays are clamped to this maximum.
   * @default Infinity
   */
  maxLatencyMs?: number;
}

/**
 * Options for the SimulatedLatencyServerTransport.
 */
export interface LatencySimulationOptions {
  /**
   * Latency settings for downstream (server → client) messages.
   * If not provided, defaults to no latency.
   */
  downstream?: DirectionalLatencyOptions;

  /**
   * Latency settings for upstream (client → server) messages.
   * If not provided, defaults to no latency.
   */
  upstream?: DirectionalLatencyOptions;
}

/**
 * Convenience function to create symmetric latency options.
 * Both upstream and downstream will use the same settings.
 *
 * @example
 * ```ts
 * const transport = new SimulatedLatencyServerTransport(
 *   registry,
 *   symmetricLatency({ latencyMs: 50, jitterMs: 10, packetLossRate: 0.01 })
 * );
 * ```
 */
export function symmetricLatency(
  options: DirectionalLatencyOptions
): LatencySimulationOptions {
  return {
    downstream: options,
    upstream: options,
  };
}

/**
 * Statistics tracked by the SimulatedLatencyServerTransport.
 */
export interface LatencySimulationStats {
  /** Total packets sent downstream */
  downstreamSent: number;
  /** Total packets dropped downstream */
  downstreamDropped: number;
  /** Total packets duplicated downstream */
  downstreamDuplicated: number;
  /** Total packets received upstream */
  upstreamReceived: number;
  /** Total packets dropped upstream */
  upstreamDropped: number;
  /** Total packets duplicated upstream */
  upstreamDuplicated: number;
  /** Number of packets currently in-flight (delayed) */
  pendingPackets: number;
}

/**
 * A ServerTransport that simulates network latency, jitter, and packet loss.
 *
 * Useful for testing how games behave under various network conditions without
 * needing actual network latency.
 *
 * @example
 * ```ts
 * // Simple symmetric latency (50ms each way, ±10ms jitter)
 * const registry = new MapConnectionRegistry();
 * const transport = new SimulatedLatencyServerTransport(
 *   registry,
 *   symmetricLatency({ latencyMs: 50, jitterMs: 10 })
 * );
 *
 * // Asymmetric latency (different up/down characteristics)
 * const transport = new SimulatedLatencyServerTransport(registry, {
 *   downstream: { latencyMs: 30, jitterMs: 5 },
 *   upstream: { latencyMs: 60, jitterMs: 20, packetLossRate: 0.02 },
 * });
 *
 * // Check statistics
 * console.log(transport.stats);
 *
 * // Update options at runtime
 * transport.updateOptions(symmetricLatency({ latencyMs: 100 }));
 *
 * // Clean up pending timeouts
 * transport.dispose();
 * ```
 */
export class SimulatedLatencyServerTransport implements ServerTransport {
  private readonly registry: ConnectionRegistry;
  private options: LatencySimulationOptions;
  private readonly handlers: Set<(playerId: string, data: Uint8Array) => void> =
    new Set();
  private readonly pendingTimeouts: Set<ReturnType<typeof setTimeout>> =
    new Set();
  private readonly _stats: LatencySimulationStats = {
    downstreamSent: 0,
    downstreamDropped: 0,
    downstreamDuplicated: 0,
    upstreamReceived: 0,
    upstreamDropped: 0,
    upstreamDuplicated: 0,
    pendingPackets: 0,
  };

  // Box-Muller spare value for normal distribution
  private hasSpare = false;
  private spare = 0;

  /**
   * Create a new SimulatedLatencyServerTransport.
   *
   * @param registry - The connection registry for looking up player connections.
   * @param options - Latency simulation options.
   */
  constructor(
    registry: ConnectionRegistry,
    options: LatencySimulationOptions = {}
  ) {
    this.registry = registry;
    this.options = options;
  }

  /**
   * Get current simulation statistics.
   */
  get stats(): Readonly<LatencySimulationStats> {
    return this._stats;
  }

  /**
   * Update latency options at runtime.
   * Does not affect packets already in-flight.
   *
   * @param options - New latency options.
   */
  updateOptions(options: LatencySimulationOptions): void {
    this.options = options;
  }

  /**
   * Get the current latency options.
   */
  getOptions(): Readonly<LatencySimulationOptions> {
    return this.options;
  }

  /**
   * Cancel all pending delayed packets and clean up.
   * Call this when shutting down to prevent memory leaks.
   */
  dispose(): void {
    for (const timeout of this.pendingTimeouts) {
      clearTimeout(timeout);
    }
    this.pendingTimeouts.clear();
    this._stats.pendingPackets = 0;
  }

  /**
   * Reset all statistics to zero.
   */
  resetStats(): void {
    this._stats.downstreamSent = 0;
    this._stats.downstreamDropped = 0;
    this._stats.downstreamDuplicated = 0;
    this._stats.upstreamReceived = 0;
    this._stats.upstreamDropped = 0;
    this._stats.upstreamDuplicated = 0;
    // Note: pendingPackets is not reset as it reflects current state
  }

  /**
   * Generate a random delay using the given directional options.
   * Uses Box-Muller transform for normal distribution.
   */
  private generateDelay(options: DirectionalLatencyOptions): number {
    const {
      latencyMs,
      jitterMs = 0,
      minLatencyMs = 0,
      maxLatencyMs = Infinity,
    } = options;

    let delay: number;
    if (jitterMs <= 0) {
      delay = latencyMs;
    } else {
      // Box-Muller transform for normal distribution
      const normal = this.sampleNormal();
      delay = latencyMs + normal * jitterMs;
    }

    // Clamp to bounds
    return Math.max(minLatencyMs, Math.min(maxLatencyMs, delay));
  }

  /**
   * Sample from standard normal distribution using Box-Muller transform.
   */
  private sampleNormal(): number {
    if (this.hasSpare) {
      this.hasSpare = false;
      return this.spare;
    }

    let u: number, v: number, s: number;
    do {
      u = Math.random() * 2 - 1;
      v = Math.random() * 2 - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);

    const mul = Math.sqrt((-2 * Math.log(s)) / s);
    this.spare = v * mul;
    this.hasSpare = true;
    return u * mul;
  }

  /**
   * Check if a packet should be dropped based on loss rate.
   */
  private shouldDrop(lossRate: number | undefined): boolean {
    return lossRate !== undefined && lossRate > 0 && Math.random() < lossRate;
  }

  /**
   * Check if a packet should be duplicated based on duplication rate.
   */
  private shouldDuplicate(duplicationRate: number | undefined): boolean {
    return (
      duplicationRate !== undefined &&
      duplicationRate > 0 &&
      Math.random() < duplicationRate
    );
  }

  /**
   * Schedule a delayed action.
   */
  private scheduleDelayed(delayMs: number, action: () => void): void {
    if (delayMs <= 0) {
      action();
      return;
    }

    this._stats.pendingPackets++;
    const timeout = setTimeout(() => {
      this.pendingTimeouts.delete(timeout);
      this._stats.pendingPackets--;
      action();
    }, delayMs);
    this.pendingTimeouts.add(timeout);
  }

  /**
   * Notify the transport that a message was received from a player.
   * The message will be delayed according to upstream latency settings.
   *
   * @param playerId - The ID of the player who sent the message.
   * @param data - The binary message data.
   */
  notifyMessage(playerId: string, data: Uint8Array): void {
    this._stats.upstreamReceived++;

    const upstream = this.options.upstream;
    if (!upstream) {
      // No upstream simulation, deliver immediately
      this.deliverToHandlers(playerId, data);
      return;
    }

    // Check for packet loss
    if (this.shouldDrop(upstream.packetLossRate)) {
      this._stats.upstreamDropped++;
      return;
    }

    // Copy the data to prevent buffer reuse issues
    const dataCopy = new Uint8Array(data);

    // Schedule delivery with delay
    const delay = this.generateDelay(upstream);
    this.scheduleDelayed(delay, () => {
      this.deliverToHandlers(playerId, dataCopy);
    });

    // Check for duplication
    if (this.shouldDuplicate(upstream.packetDuplicationRate)) {
      this._stats.upstreamDuplicated++;
      const dupDelay = this.generateDelay(upstream);
      const dupCopy = new Uint8Array(data);
      this.scheduleDelayed(dupDelay, () => {
        this.deliverToHandlers(playerId, dupCopy);
      });
    }
  }

  /**
   * Deliver a message to all registered handlers.
   */
  private deliverToHandlers(playerId: string, data: Uint8Array): void {
    for (const handler of this.handlers) {
      handler(playerId, data);
    }
  }

  /**
   * Send binary data to a specific player.
   * The message will be delayed according to downstream latency settings.
   *
   * @param playerId - The player to send to.
   * @param data - The data to send.
   */
  sendTo(playerId: string, data: Uint8Array | ArrayBuffer): void {
    this._stats.downstreamSent++;

    const downstream = this.options.downstream;
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;

    if (!downstream) {
      // No downstream simulation, send immediately
      this.doSendTo(playerId, bytes);
      return;
    }

    // Check for packet loss
    if (this.shouldDrop(downstream.packetLossRate)) {
      this._stats.downstreamDropped++;
      return;
    }

    // Copy the data to prevent buffer reuse issues
    const bytesCopy = new Uint8Array(bytes);

    // Schedule send with delay
    const delay = this.generateDelay(downstream);
    this.scheduleDelayed(delay, () => {
      this.doSendTo(playerId, bytesCopy);
    });

    // Check for duplication
    if (this.shouldDuplicate(downstream.packetDuplicationRate)) {
      this._stats.downstreamDuplicated++;
      const dupDelay = this.generateDelay(downstream);
      const dupCopy = new Uint8Array(bytes);
      this.scheduleDelayed(dupDelay, () => {
        this.doSendTo(playerId, dupCopy);
      });
    }
  }

  /**
   * Actually send data to a player via the registry.
   */
  private doSendTo(playerId: string, data: Uint8Array): void {
    const send = this.registry.getConnection(playerId);
    if (send) {
      send(data);
    }
  }

  /**
   * Send binary data to all connected players.
   * Each player's message will be independently delayed.
   *
   * @param data - The data to send.
   */
  broadcast(data: Uint8Array | ArrayBuffer): void {
    const playerIds = this.registry.getAllPlayerIds();
    for (const playerId of playerIds) {
      this.sendTo(playerId, data);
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
