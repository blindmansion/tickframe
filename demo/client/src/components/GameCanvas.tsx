/**
 * GameCanvas Component - Full-screen canvas with game session management.
 */

import { useRef, useEffect, useCallback } from "react";
import type { RuntimeOptions } from "tickframe";
import type { GameId } from "@demo/games";
import { useGameSession } from "../hooks/useGameSession";
import { GameOverlay } from "./GameOverlay";

interface GameCanvasProps {
  gameId: GameId;
  roomId: string;
  playerId: string;
  config: unknown;
  options: RuntimeOptions;
}

export function GameCanvas({
  gameId,
  roomId,
  playerId,
  config,
  options,
}: GameCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Resize canvas to fill window
  const updateCanvasSize = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Get device pixel ratio for crisp rendering
    const dpr = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;

    // Set the canvas buffer size (actual pixels)
    canvas.width = width * dpr;
    canvas.height = height * dpr;

    // Set the CSS size (display size)
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    // Scale the context to account for device pixel ratio
    const ctx = canvas.getContext("2d");
    if (ctx) {
      // Reset transform first to avoid accumulating scales
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }, []);

  // Set up resize handling
  useEffect(() => {
    updateCanvasSize();

    let resizeTimeout: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      // Debounce resize events
      clearTimeout(resizeTimeout);
      resizeTimeout = setTimeout(updateCanvasSize, 50);
    };

    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      clearTimeout(resizeTimeout);
    };
  }, [updateCanvasSize]);

  // Connect to game session
  useGameSession({
    gameId,
    roomId,
    playerId,
    config,
    options,
    canvasRef,
  });

  return (
    <div className="fixed inset-0 bg-black">
      <canvas
        ref={canvasRef}
        className="block w-full h-full"
        tabIndex={0}
        autoFocus
      />
      <GameOverlay playerId={playerId} roomId={roomId} />
    </div>
  );
}
