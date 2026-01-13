/**
 * API Client - Calls to the demo server.
 */

// The server runs on port 3000 by default
const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:3000";

// =============================================================================
// API Types
// =============================================================================

export interface GameInfo {
  id: string;
  name: string;
  defaultConfig: unknown;
  runtimeOptions: {
    tickRate: number;
  };
}

export interface RoomInfo {
  gameId: string;
  roomId: string;
  playerCount: number;
  config: unknown;
  options: {
    tickRate: number;
    inputBufferSize: number;
    stateBufferSize: number;
  };
  createdAt: number;
}

export interface JoinResponse {
  playerId: string;
  roomId: string;
  config: unknown;
  options: {
    tickRate: number;
    inputBufferSize: number;
    stateBufferSize: number;
  };
  isNewRoom: boolean;
}

// =============================================================================
// API Helpers
// =============================================================================

export async function fetchGames(): Promise<GameInfo[]> {
  const response = await fetch(`${BASE_URL}/api/games`);
  if (!response.ok) throw new Error("Failed to fetch games");
  return response.json();
}

export async function fetchRooms(gameId: string): Promise<RoomInfo[]> {
  const response = await fetch(`${BASE_URL}/api/games/${gameId}/rooms`);
  if (!response.ok) throw new Error("Failed to fetch rooms");
  return response.json(); // Server returns array directly
}

export async function fetchRoom(
  gameId: string,
  roomId: string
): Promise<RoomInfo> {
  const response = await fetch(`${BASE_URL}/api/games/${gameId}/rooms/${roomId}`);
  if (!response.ok) throw new Error("Room not found");
  return response.json();
}

export async function joinRoom(
  gameId: string,
  roomId: string,
  options?: { tickRate?: number; [key: string]: unknown }
): Promise<JoinResponse> {
  const params = new URLSearchParams();
  if (options) {
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined) {
        params.set(key, String(value));
      }
    }
  }
  
  const url = `${BASE_URL}/api/games/${gameId}/rooms/${roomId}/join${params.toString() ? `?${params}` : ""}`;
  const response = await fetch(url, { method: "POST" });
  if (!response.ok) throw new Error("Failed to join room");
  return response.json();
}

/**
 * Get the WebSocket URL for a game room.
 */
export function getWebSocketUrl(
  gameId: string,
  roomId: string,
  playerId: string
): string {
  const wsBase = BASE_URL.replace(/^http/, "ws");
  return `${wsBase}/ws/${gameId}/${roomId}?playerId=${encodeURIComponent(playerId)}`;
}
