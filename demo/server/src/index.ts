/**
 * Demo Server - Elysia server with room management and WebSocket support.
 */

import { Elysia, t } from "elysia";
import { cors } from "@elysiajs/cors";
import { games, type GameId } from "@demo/games";
import { roomManager, type Room } from "./rooms";
import { wsHandler } from "./ws";

// =============================================================================
// Helpers
// =============================================================================

function generatePlayerId(): string {
  return Math.random().toString(36).substring(2, 10);
}

function isValidGameId(gameId: string): gameId is GameId {
  return gameId in games;
}

function serializeRoom(room: Room) {
  return {
    gameId: room.gameId,
    roomId: room.roomId,
    playerCount: roomManager.getConnectedPlayerCount(room),
    config: room.config,
    options: room.options,
    createdAt: room.createdAt,
  };
}

// =============================================================================
// App
// =============================================================================

const app = new Elysia()
  .onRequest(({ request }) => {
    console.log(`[HTTP] ${request.method} ${request.url}`);
  })
  .use(cors())
  .use(wsHandler)

  // List available games
  .get("/api/games", () => {
    return Object.entries(games).map(([id, game]) => ({
      id,
      name: game.name,
      defaultConfig: game.defaultConfig,
      runtimeOptions: game.runtimeOptions,
    }));
  })

  // List active rooms for a game
  .get(
    "/api/games/:gameId/rooms",
    ({ params, set }) => {
      const { gameId } = params;

      if (!isValidGameId(gameId)) {
        set.status = 404;
        return { error: "Game not found" };
      }

      const rooms = roomManager.getRoomsForGame(gameId);
      return rooms.map(serializeRoom);
    },
    {
      params: t.Object({
        gameId: t.String(),
      }),
    }
  )

  // Get room info
  .get(
    "/api/games/:gameId/rooms/:roomId",
    ({ params, set }) => {
      const { gameId, roomId } = params;

      if (!isValidGameId(gameId)) {
        set.status = 404;
        return { error: "Game not found" };
      }

      const room = roomManager.getRoom(gameId, roomId);
      if (!room) {
        set.status = 404;
        return { error: "Room not found" };
      }

      return serializeRoom(room);
    },
    {
      params: t.Object({
        gameId: t.String(),
        roomId: t.String(),
      }),
    }
  )

  // Join or create room
  .post(
    "/api/games/:gameId/rooms/:roomId/join",
    ({ params, query, set }) => {
      const { gameId, roomId } = params;

      if (!isValidGameId(gameId)) {
        set.status = 404;
        return { error: "Game not found" };
      }

      // Parse config overrides from query params
      const configOverrides: Record<string, unknown> = {};
      const optionsOverrides: { tickRate?: number } = {};

      // Handle tickRate as runtime option
      const tickRateStr = (query as Record<string, string>).tickRate;
      if (tickRateStr) {
        const tickRate = parseInt(tickRateStr, 10);
        if (!isNaN(tickRate) && tickRate > 0) {
          optionsOverrides.tickRate = tickRate;
        }
      }

      // Handle game-specific config overrides
      // These are game-specific, so we pass them through as-is
      for (const [key, value] of Object.entries(
        query as Record<string, string>
      )) {
        if (key === "tickRate") continue; // Already handled

        // Try to parse as number, otherwise keep as string
        const numValue = parseFloat(value);
        configOverrides[key] = isNaN(numValue) ? value : numValue;
      }

      // Create or get room
      const { room, isNew } = roomManager.createRoom(
        gameId,
        roomId,
        Object.keys(configOverrides).length > 0 ? configOverrides : undefined,
        Object.keys(optionsOverrides).length > 0 ? optionsOverrides : undefined
      );

      // Generate player ID and add to room
      const playerId = generatePlayerId();
      roomManager.addPlayer(room, playerId);

      console.log(
        `[API] Player ${playerId} joined ${gameId}:${roomId} (new: ${isNew})`
      );

      return {
        playerId,
        config: room.config,
        options: room.options,
        isNewRoom: isNew,
      };
    },
    {
      params: t.Object({
        gameId: t.String(),
        roomId: t.String(),
      }),
    }
  )

  .listen(3000);

// Start cleanup interval
roomManager.startCleanupInterval();

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("\nShutting down...");
  await roomManager.shutdown();
  process.exit(0);
});

console.log(
  `🦊 Demo server running at ${app.server?.hostname}:${app.server?.port}`
);
console.log(`[DEBUG] Server started with logging enabled`);

// Export type for Eden
export type App = typeof app;
