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
  WebSocketServerTransport,
  MapConnectionRegistry,
} from "tickframe/server";
import { games, type GameId } from "@demo/games";

// =============================================================================
// Types
// =============================================================================

export interface Room {
  gameId: GameId;
  roomId: string;
  runtime: ServerRuntime<never, never, never>;
  loop: ServerLoop<never, never, never>;
  transport: WebSocketServerTransport;
  registry: MapConnectionRegistry;
  config: unknown;
  options: RuntimeOptions;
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

    // Create transport with registry
    const registry = new MapConnectionRegistry();
    const transport = new WebSocketServerTransport(registry);

    // Create runtime
    const runtime = createServerRuntime(
      game.serverDefinition,
      transport,
      config,
      options
    );

    // Create loop with tick logging
    const loop = new ServerLoop({
      runtime,
      onTick: (tick, duration) => {
        // Log every 60th tick (about every 3 seconds at 20 tick/s)
        if (tick % 60 === 0) {
          console.log(
            `[ServerLoop] Room ${gameId}:${roomId} tick ${tick}, duration: ${duration.toFixed(
              2
            )}ms, players: ${registry.size}`
          );
        }
      },
    });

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
      players: new Set(),
      createdAt: Date.now(),
      lastActivity: Date.now(),
    };

    this.rooms.set(key, room);

    // Start the game loop
    loop.start();

    console.log(`[RoomManager] Created room ${key}`);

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
    }

    await Promise.all(stopPromises);
    this.rooms.clear();

    console.log("[RoomManager] Shutdown complete");
  }
}

// Singleton instance
export const roomManager = new RoomManager();
