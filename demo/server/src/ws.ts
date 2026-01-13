/**
 * WebSocket Handler - Handles WebSocket connections for game rooms.
 */

import { Elysia, t } from "elysia";
import { roomManager } from "./rooms";
import { games, type GameId } from "@demo/games";

// =============================================================================
// WebSocket Handler
// =============================================================================

export const wsHandler = new Elysia()
  .ws("/ws/:gameId/:roomId", {
    query: t.Object({
      playerId: t.String(),
    }),
    params: t.Object({
      gameId: t.String(),
      roomId: t.String(),
    }),

    open(ws) {
      console.log(`[WS] Connection opened!`);
      const { gameId, roomId } = ws.data.params;
      const { playerId } = ws.data.query;
      console.log(`[WS] Params: gameId=${gameId}, roomId=${roomId}, playerId=${playerId}`);

      // Validate game exists
      if (!(gameId in games)) {
        console.log(`[WS] Unknown game: ${gameId}`);
        ws.close(4000, "Unknown game");
        return;
      }

      // Get room
      const room = roomManager.getRoom(gameId, roomId);
      if (!room) {
        console.log(`[WS] Room not found: ${gameId}:${roomId}`);
        ws.close(4001, "Room not found");
        return;
      }

      // Validate player has joined via HTTP
      if (!room.players.has(playerId)) {
        console.log(`[WS] Player ${playerId} not in room ${gameId}:${roomId}`);
        ws.close(4002, "Player not in room");
        return;
      }

      // Register connection - send as Buffer to ensure binary transmission
      room.registry.register(playerId, (data) => {
        // Ensure we send as binary (Buffer) not text
        // Data is Uint8Array, convert to Buffer for proper binary transmission
        const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
        ws.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      });

      console.log(`[WS] Player ${playerId} connected to ${gameId}:${roomId}, registry size: ${room.registry.size}`);
    },

    message(ws, message) {
      const { gameId, roomId } = ws.data.params;
      const { playerId } = ws.data.query;

      const room = roomManager.getRoom(gameId, roomId);
      if (!room) {
        return;
      }

      // Convert message to Uint8Array if needed
      let data: Uint8Array;
      if (message instanceof ArrayBuffer) {
        data = new Uint8Array(message);
      } else if (message instanceof Uint8Array) {
        data = message;
      } else if (typeof message === "string") {
        // Shouldn't happen with binary protocol, but handle gracefully
        data = new TextEncoder().encode(message);
      } else {
        // Buffer type from Bun
        data = new Uint8Array(message as Buffer);
      }

      // Notify transport of message
      room.transport.notifyMessage(playerId, data);
    },

    close(ws) {
      const { gameId, roomId } = ws.data.params;
      const { playerId } = ws.data.query;

      const room = roomManager.getRoom(gameId, roomId);
      if (!room) {
        return;
      }

      // Unregister connection
      room.registry.unregister(playerId);

      // Remove player from room
      roomManager.removePlayer(room, playerId);

      console.log(
        `[WS] Player ${playerId} disconnected from ${gameId}:${roomId}`
      );
    },
  });
