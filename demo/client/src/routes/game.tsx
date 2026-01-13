/**
 * Game Page - Join and play a game room.
 */

import { useEffect } from "react";
import { useParams, useSearch, useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { joinRoom, type JoinResponse } from "../api";
import { useGameStore } from "../stores/gameStore";
import { GameCanvas } from "../components/GameCanvas";
import type { GameId } from "@demo/games";

export function GamePage() {
  const { gameId, roomId } = useParams({ from: "/$gameId/$roomId" });
  const search = useSearch({ from: "/$gameId/$roomId" });
  const navigate = useNavigate();
  const { status, playerId, setStatus, setPlayerId, setError, reset } = useGameStore();

  // Parse config overrides from search params
  const configOverrides: Record<string, unknown> = {};
  let tickRateOverride: number | undefined;

  if (search && typeof search === "object") {
    for (const [key, value] of Object.entries(search)) {
      if (key === "tickRate") {
        tickRateOverride = parseInt(value as string, 10);
      } else {
        // Try to parse as number
        const numValue = parseFloat(value as string);
        configOverrides[key] = isNaN(numValue) ? value : numValue;
      }
    }
  }

  // Join mutation
  const joinMutation = useMutation({
    mutationFn: () =>
      joinRoom(gameId, roomId, {
        ...configOverrides,
        ...(tickRateOverride ? { tickRate: tickRateOverride } : {}),
      }),
    onSuccess: (data: JoinResponse) => {
      setPlayerId(data.playerId);
      setStatus("connecting");
    },
    onError: (error: Error) => {
      setError(error.message);
    },
  });

  // Join on mount
  useEffect(() => {
    reset();
    setStatus("joining");
    joinMutation.mutate();

    return () => {
      reset();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, roomId]);

  // Go back handler
  const handleBack = () => {
    reset();
    navigate({ to: "/" });
  };

  // Render states
  if (status === "joining" || !playerId) {
    return (
      <div className="fixed inset-0 bg-zinc-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-6">
          <div className="w-16 h-16 border-2 border-zinc-800 border-t-cyan-500 rounded-full animate-spin" />
          <div className="text-zinc-400 uppercase tracking-widest text-sm">
            Joining room...
          </div>
          <button
            onClick={handleBack}
            className="mt-4 text-zinc-500 hover:text-zinc-300 text-sm transition-colors cursor-pointer"
          >
            ← Back to lobby
          </button>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="fixed inset-0 bg-zinc-950 flex items-center justify-center">
        <div className="flex flex-col items-center gap-6 max-w-md text-center px-6">
          <div className="w-16 h-16 rounded-full bg-red-950/50 border border-red-500/30 flex items-center justify-center">
            <svg
              className="w-8 h-8 text-red-500"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </div>
          <div>
            <h2 className="text-xl font-semibold text-zinc-100 mb-2">
              Connection Failed
            </h2>
            <p className="text-zinc-500">
              {useGameStore.getState().error ?? "Unknown error"}
            </p>
          </div>
          <button
            onClick={handleBack}
            className="mt-4 px-6 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 rounded-lg transition-colors cursor-pointer"
          >
            ← Back to lobby
          </button>
        </div>
      </div>
    );
  }

  // Get join response data
  const joinData = joinMutation.data;
  if (!joinData) {
    return null;
  }

  return (
    <GameCanvas
      gameId={gameId as GameId}
      roomId={roomId}
      playerId={playerId}
      config={joinData.config}
      options={joinData.options}
    />
  );
}
