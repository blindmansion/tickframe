/**
 * GameOverlay Component - HUD overlay with connection status and info.
 */

import { useGameStore } from "../stores/gameStore";

interface GameOverlayProps {
  playerId: string;
  roomId: string;
}

export function GameOverlay({ playerId, roomId }: GameOverlayProps) {
  const { status, rtt, error } = useGameStore();

  // Status indicator color
  const statusColor = {
    idle: "bg-zinc-500",
    joining: "bg-amber-500 animate-pulse",
    connecting: "bg-amber-500 animate-pulse",
    connected: "bg-emerald-500",
    disconnected: "bg-red-500",
    error: "bg-red-500",
  }[status];

  return (
    <div className="fixed top-0 left-0 right-0 pointer-events-none select-none">
      {/* Top bar with status */}
      <div className="flex items-center justify-between p-3 text-xs">
        {/* Left: Status indicator */}
        <div className="flex items-center gap-2 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10">
          <span className={`w-2 h-2 rounded-full ${statusColor}`} />
          <span className="text-zinc-400 uppercase tracking-wider">{status}</span>
        </div>

        {/* Right: RTT and info */}
        <div className="flex items-center gap-3 bg-black/50 backdrop-blur-sm px-3 py-1.5 rounded-full border border-white/10">
          <span className="text-zinc-500">
            RTT: <span className="text-zinc-300 tabular-nums">{rtt.toFixed(0)}ms</span>
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-zinc-500">
            Room: <span className="text-zinc-300">{roomId}</span>
          </span>
          <span className="text-zinc-600">|</span>
          <span className="text-zinc-500">
            ID: <span className="text-zinc-300 font-mono">{playerId.slice(0, 6)}</span>
          </span>
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="bg-red-950/80 backdrop-blur border border-red-500/50 text-red-300 px-6 py-4 rounded-lg max-w-md text-center">
            <div className="text-red-400 font-semibold mb-1">Error</div>
            <div>{error}</div>
          </div>
        </div>
      )}

      {/* Connecting overlay */}
      {(status === "joining" || status === "connecting") && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="flex flex-col items-center gap-4">
            <div className="w-12 h-12 border-2 border-zinc-600 border-t-cyan-400 rounded-full animate-spin" />
            <span className="text-zinc-400 uppercase tracking-widest text-sm">
              {status === "joining" ? "Joining..." : "Connecting..."}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
