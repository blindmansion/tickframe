/**
 * Zustand Store for Game State
 */

import { create } from "zustand";

export type GameStatus =
  | "idle"
  | "joining"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

interface GameStore {
  status: GameStatus;
  playerId: string | null;
  error: string | null;

  setStatus: (status: GameStatus) => void;
  setPlayerId: (id: string | null) => void;
  setError: (error: string | null) => void;
  reset: () => void;
}

const initialState = {
  status: "idle" as const,
  playerId: null,
  error: null,
};

export const useGameStore = create<GameStore>((set) => ({
  ...initialState,

  setStatus: (status) => set({ status }),
  setPlayerId: (playerId) => set({ playerId }),
  setError: (error) => set({ error, status: error ? "error" : undefined }),

  reset: () => set(initialState),
}));
