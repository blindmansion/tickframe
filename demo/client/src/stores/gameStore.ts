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
  rtt: number;

  setStatus: (status: GameStatus) => void;
  setPlayerId: (id: string | null) => void;
  setError: (error: string | null) => void;
  setRtt: (rtt: number) => void;
  reset: () => void;
}

const initialState = {
  status: "idle" as const,
  playerId: null,
  error: null,
  rtt: 0,
};

export const useGameStore = create<GameStore>((set) => ({
  ...initialState,

  setStatus: (status) => set({ status }),
  setPlayerId: (playerId) => set({ playerId }),
  setError: (error) => set({ error, status: error ? "error" : undefined }),
  setRtt: (rtt) => set({ rtt }),

  reset: () => set(initialState),
}));
