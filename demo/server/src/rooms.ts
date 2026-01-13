/**
 * Room Manager - Manages game rooms and their lifecycles.
 */

import {
  createServerRuntime,
  type RuntimeOptions,
  type ServerRuntime,
} from "tickframe";
import {
  ServerLoop,
  SimulatedLatencyServerTransport,
  MapConnectionRegistry,
  symmetricLatency,
  type LatencySimulationOptions,
} from "tickframe/server";
import { games, type GameId } from "@demo/games";

// =============================================================================
// Latency Simulation Config - Edit these values for testing
// =============================================================================

/**
 * Simulated network conditions for testing.
 * Set latencyMs to 0 to disable latency simulation.
 */
export const SIMULATED_LATENCY = {
  /** Mean one-way latency in milliseconds (0 = disabled) */
  latencyMs: 80,
  /** Standard deviation (jitter) in milliseconds */
  jitterMs: 10,
  /** Packet loss rate from 0 to 1 (e.g., 0.02 = 2%) */
  packetLossRate: 0,
  /** Packet duplication rate from 0 to 1 (e.g., 0.01 = 1%) */
  packetDuplicationRate: 0,
};

// =============================================================================
// Types
// =============================================================================

/**
 * Latency simulation settings for a room.
 */
export interface RoomLatencyOptions {
  /** Mean one-way latency in milliseconds */
  latencyMs: number;
  /** Standard deviation (jitter) in milliseconds */
  jitterMs: number;
  /** Packet loss rate from 0 to 1 */
  packetLossRate: number;
  /** Packet duplication rate from 0 to 1 */
  packetDuplicationRate: number;
}

export interface Room {
  gameId: GameId;
  roomId: string;
  runtime: ServerRuntime<never, never, never>;
  loop: ServerLoop<never, never, never>;
  transport: SimulatedLatencyServerTransport;
  registry: MapConnectionRegistry;
  config: unknown;
  options: RuntimeOptions;
  /** Latency simulation settings */
  latency: RoomLatencyOptions;
  /** Set of player IDs that have joined but may or may not be connected */
  players: Set<string>;
  createdAt: number;
  lastActivity: number;
}

// =============================================================================
// Room Manager
// =============================================================================

const GRACE_PERIOD_MS = 2 * 60 * 1000; // 2 minutes
const CLEANUP_INTERVAL_MS = 30 * 1000; // Check every 30 seconds

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private cleanupIntervalId: ReturnType<typeof setInterval> | undefined;

  /**
   * Generate a room key from gameId and roomId.
   */
  private roomKey(gameId: string, roomId: string): string {
    return `${gameId}:${roomId}`;
  }

  /**
   * Get an existing room.
   */
  getRoom(gameId: string, roomId: string): Room | undefined {
    return this.rooms.get(this.roomKey(gameId, roomId));
  }

  /**
   * Create a new room or return existing one.
   * Config overrides are only applied when creating a new room.
   */
  createRoom(
    gameId: GameId,
    roomId: string,
    configOverrides?: Record<string, unknown>,
    optionsOverrides?: Partial<RuntimeOptions>
  ): { room: Room; isNew: boolean } {
    const key = this.roomKey(gameId, roomId);
    const existing = this.rooms.get(key);

    if (existing) {
      return { room: existing, isNew: false };
    }

    const game = games[gameId];
    if (!game) {
      throw new Error(`Unknown game: ${gameId}`);
    }

    // Merge config with overrides
    const config = configOverrides
      ? { ...game.defaultConfig, ...configOverrides }
      : { ...game.defaultConfig };

    // Merge options with overrides
    const options: RuntimeOptions = optionsOverrides
      ? { ...game.runtimeOptions, ...optionsOverrides }
      : { ...game.runtimeOptions };

    // Use global latency config
    const latency: RoomLatencyOptions = { ...SIMULATED_LATENCY };

    // Create transport with registry and latency simulation
    const registry = new MapConnectionRegistry();
    const latencyOptions: LatencySimulationOptions =
      latency.latencyMs > 0 ||
      latency.jitterMs > 0 ||
      latency.packetLossRate > 0 ||
      latency.packetDuplicationRate > 0
        ? symmetricLatency({
            latencyMs: latency.latencyMs,
            jitterMs: latency.jitterMs,
            packetLossRate: latency.packetLossRate,
            packetDuplicationRate: latency.packetDuplicationRate,
          })
        : {};
    const transport = new SimulatedLatencyServerTransport(
      registry,
      latencyOptions
    );

    // Create runtime
    const runtime = createServerRuntime(
      // @ts-expect-error - We store heterogeneous game types in the same map
      game.serverDefinition,
      transport,
      config,
      options
    );

    const loop = new ServerLoop({ runtime });

    const room: Room = {
      gameId,
      roomId,
      // Cast to never types since we're storing heterogeneous rooms
      runtime: runtime as unknown as Room["runtime"],
      loop: loop as unknown as Room["loop"],
      transport,
      registry,
      config,
      options,
      latency,
      players: new Set(),
      createdAt: Date.now(),
      lastActivity: Date.now(),
    };

    this.rooms.set(key, room);

    // Start the game loop
    loop.start();

    const latencyInfo =
      latency.latencyMs > 0 || latency.jitterMs > 0
        ? ` (latency: ${latency.latencyMs}ms ± ${latency.jitterMs}ms)`
        : "";
    console.log(`[RoomManager] Created room ${key}${latencyInfo}`);

    return { room, isNew: true };
  }

  /**
   * Destroy a room, stopping its loop and cleaning up.
   */
  async destroyRoom(gameId: string, roomId: string): Promise<void> {
    const key = this.roomKey(gameId, roomId);
    const room = this.rooms.get(key);

    if (!room) {
      return;
    }

    // Stop the loop
    await room.loop.stop();

    // Clean up transport (cancels any pending delayed packets)
    room.transport.dispose();

    // Remove from map
    this.rooms.delete(key);

    console.log(`[RoomManager] Destroyed room ${key}`);
  }

  /**
   * Add a player to a room (pre-WebSocket connection).
   */
  addPlayer(room: Room, playerId: string): void {
    room.players.add(playerId);
    room.runtime.playerJoined(playerId);
    room.lastActivity = Date.now();
    console.log(
      `[RoomManager] Added player ${playerId} to ${room.gameId}:${room.roomId}`
    );
  }

  /**
   * Remove a player from a room.
   */
  removePlayer(room: Room, playerId: string): void {
    room.players.delete(playerId);
    room.runtime.playerLeft(playerId);
    room.lastActivity = Date.now();
  }

  /**
   * Get the number of connected players in a room.
   */
  getConnectedPlayerCount(room: Room): number {
    return room.registry.size;
  }

  /**
   * List all rooms for a specific game.
   */
  getRoomsForGame(gameId: string): Room[] {
    const rooms: Room[] = [];
    for (const room of this.rooms.values()) {
      if (room.gameId === gameId) {
        rooms.push(room);
      }
    }
    return rooms;
  }

  /**
   * Start the cleanup interval to remove empty rooms past grace period.
   */
  startCleanupInterval(): void {
    if (this.cleanupIntervalId) {
      return;
    }

    this.cleanupIntervalId = setInterval(() => {
      this.cleanupEmptyRooms();
    }, CLEANUP_INTERVAL_MS);
  }

  /**
   * Stop the cleanup interval.
   */
  stopCleanupInterval(): void {
    if (this.cleanupIntervalId) {
      clearInterval(this.cleanupIntervalId);
      this.cleanupIntervalId = undefined;
    }
  }

  /**
   * Clean up empty rooms past the grace period.
   */
  private cleanupEmptyRooms(): void {
    const now = Date.now();

    for (const [key, room] of this.rooms) {
      // Only clean up if no connected players and past grace period
      if (
        room.registry.size === 0 &&
        now - room.lastActivity > GRACE_PERIOD_MS
      ) {
        console.log(`[RoomManager] Cleaning up empty room ${key}`);
        this.destroyRoom(room.gameId, room.roomId);
      }
    }
  }

  /**
   * Shutdown all rooms gracefully.
   */
  async shutdown(): Promise<void> {
    this.stopCleanupInterval();

    const stopPromises: Promise<void>[] = [];
    for (const room of this.rooms.values()) {
      stopPromises.push(room.loop.stop());
      room.transport.dispose();
    }

    await Promise.all(stopPromises);
    this.rooms.clear();

    console.log("[RoomManager] Shutdown complete");
  }
}

// Singleton instance
export const roomManager = new RoomManager();
