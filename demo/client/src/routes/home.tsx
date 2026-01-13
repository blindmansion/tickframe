/**
 * Home Page - Game list and room browser.
 */

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { fetchGames, fetchRooms, type GameInfo, type RoomInfo } from "../api";

function generateRoomId(): string {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

export function HomePage() {
  const navigate = useNavigate();

  const { data: games, isLoading: gamesLoading } = useQuery({
    queryKey: ["games"],
    queryFn: fetchGames,
  });

  return (
    <div className="min-h-screen bg-gradient-to-br from-zinc-950 via-zinc-900 to-zinc-950">
      {/* Header */}
      <header className="border-b border-zinc-800/50 bg-black/30 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-5xl mx-auto px-6 py-4">
          <h1 className="text-2xl font-bold tracking-tight">
            <span className="text-cyan-400">tick</span>
            <span className="text-zinc-300">frame</span>
            <span className="text-zinc-600 font-normal ml-2 text-lg">demo</span>
          </h1>
        </div>
      </header>

      {/* Main content */}
      <main className="max-w-5xl mx-auto px-6 py-12">
        {gamesLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="w-8 h-8 border-2 border-zinc-700 border-t-cyan-500 rounded-full animate-spin" />
          </div>
        ) : games && games.length > 0 ? (
          <div className="space-y-12">
            {games.map((game) => (
              <GameCard key={game.id} game={game} navigate={navigate} />
            ))}
          </div>
        ) : (
          <div className="text-center py-20 text-zinc-500">
            No games available. Is the server running?
          </div>
        )}
      </main>
    </div>
  );
}

interface GameCardProps {
  game: GameInfo;
  navigate: ReturnType<typeof useNavigate>;
}

function GameCard({ game, navigate }: GameCardProps) {
  const { data: rooms } = useQuery({
    queryKey: ["rooms", game.id],
    queryFn: () => fetchRooms(game.id),
    refetchInterval: 5000,
  });

  const handleCreateRoom = () => {
    const roomId = generateRoomId();
    navigate({ to: "/$gameId/$roomId", params: { gameId: game.id, roomId } });
  };

  const handleJoinRoom = (roomId: string) => {
    navigate({ to: "/$gameId/$roomId", params: { gameId: game.id, roomId } });
  };

  return (
    <div className="bg-zinc-900/50 border border-zinc-800/50 rounded-2xl overflow-hidden">
      {/* Game header */}
      <div className="px-6 py-5 border-b border-zinc-800/50 flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-zinc-100">{game.name}</h2>
          <p className="text-sm text-zinc-500 mt-1">
            {game.runtimeOptions.tickRate} tick/s
          </p>
        </div>
        <button
          onClick={handleCreateRoom}
          className="px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-medium rounded-lg transition-colors flex items-center gap-2 cursor-pointer"
        >
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 4v16m8-8H4"
            />
          </svg>
          Create Room
        </button>
      </div>

      {/* Rooms list */}
      <div className="p-4">
        {rooms && rooms.length > 0 ? (
          <div className="grid gap-2">
            {rooms.map((room) => (
              <RoomRow
                key={room.roomId}
                room={room}
                onJoin={() => handleJoinRoom(room.roomId)}
              />
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-zinc-600 text-sm">
            No active rooms. Create one to start playing!
          </div>
        )}
      </div>
    </div>
  );
}

interface RoomRowProps {
  room: RoomInfo;
  onJoin: () => void;
}

function RoomRow({ room, onJoin }: RoomRowProps) {
  const timeAgo = formatTimeAgo(room.createdAt);

  return (
    <button
      onClick={onJoin}
      className="w-full px-4 py-3 bg-zinc-800/30 hover:bg-zinc-800/60 border border-zinc-700/30 hover:border-zinc-600/50 rounded-lg transition-all group flex items-center justify-between cursor-pointer"
    >
      <div className="flex items-center gap-4">
        <span className="font-mono text-cyan-400 font-semibold">
          {room.roomId}
        </span>
        <span className="text-zinc-500 text-sm">{timeAgo}</span>
      </div>
      <div className="flex items-center gap-4">
        <span className="text-zinc-400 text-sm tabular-nums">
          {room.playerCount} player{room.playerCount !== 1 ? "s" : ""}
        </span>
        <span className="text-cyan-500 group-hover:text-cyan-400 text-sm font-medium opacity-0 group-hover:opacity-100 transition-opacity">
          Join →
        </span>
      </div>
    </button>
  );
}

function formatTimeAgo(timestamp: number): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);

  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
