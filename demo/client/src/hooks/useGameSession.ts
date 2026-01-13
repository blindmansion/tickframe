/**
 * Game Session Hook - Manages game connection lifecycle.
 */

import { useEffect, useRef } from "react";
import {
  connectToGame,
  KeyboardState,
  type GameSession,
} from "tickframe/browser";
import { games, type GameId } from "@demo/games";
import type { RuntimeOptions } from "tickframe";
import { useGameStore } from "../stores/gameStore";
import { getWebSocketUrl } from "../api";
import { useMouseInput, calculateAimAngle } from "./useMouseInput";

interface UseGameSessionOptions {
  gameId: GameId;
  roomId: string;
  playerId: string;
  config: unknown;
  options: RuntimeOptions;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
}

// Type for the session, using any for the generic parameters since they vary by game
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyGameSession = GameSession<any, any, any, CanvasRenderingContext2D>;

export function useGameSession({
  gameId,
  roomId,
  playerId,
  config,
  options,
  canvasRef,
}: UseGameSessionOptions) {
  const sessionRef = useRef<AnyGameSession | null>(null);
  const keyboardRef = useRef<KeyboardState | null>(null);
  const mousePos = useMouseInput(canvasRef);
  const { setStatus, setRtt, setError } = useGameStore();

  useEffect(() => {
    // Get the game definition
    const game = games[gameId];
    if (!game) {
      setError(`Unknown game: ${gameId}`);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) {
      setError("Canvas not ready");
      return;
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Could not get canvas context");
      return;
    }

    // Set up keyboard input
    const keyboard = new KeyboardState();
    keyboard.attach();
    keyboardRef.current = keyboard;

    // Track RTT
    let rttInterval: ReturnType<typeof setInterval> | null = null;

    // Connect to the game
    setStatus("connecting");

    const connect = async () => {
      try {
        const wsUrl = getWebSocketUrl(gameId, roomId, playerId);

        const session = await connectToGame({
          url: wsUrl,
          game: game.clientDefinition,
          // @ts-expect-error - config comes from API as unknown but matches game.clientDefinition's expected type
          config,
          playerId,
          renderContext: ctx,
          options,
          autoStart: true,
          onInput: () => {
            // Get current player position for aim calculation
            const state = session.runtime.getState();
            const player = state?.players?.get?.(playerId);
            const playerX = player?.x ?? canvas.width / 2;
            const playerY = player?.y ?? canvas.height / 2;

            // Calculate movement from keyboard
            const dx =
              (keyboard.isDown("d") || keyboard.isDown("ArrowRight") ? 1 : 0) -
              (keyboard.isDown("a") || keyboard.isDown("ArrowLeft") ? 1 : 0);
            const dy =
              (keyboard.isDown("s") || keyboard.isDown("ArrowDown") ? 1 : 0) -
              (keyboard.isDown("w") || keyboard.isDown("ArrowUp") ? 1 : 0);

            // Calculate aim angle from player to mouse
            const aimAngle = calculateAimAngle(
              playerX,
              playerY,
              mousePos.current.x,
              mousePos.current.y
            );

            // Check for shooting
            const shoot = keyboard.isDown(" ");

            return { dx, dy, aimAngle, shoot };
          },
          onDisconnect: () => {
            setStatus("disconnected");
            if (rttInterval) clearInterval(rttInterval);
          },
          onError: (e) => {
            console.error("WebSocket error:", e);
            setError("Connection error");
          },
        });

        sessionRef.current = session;
        setStatus("connected");

        // TODO: RTT tracking is not yet exposed by tickframe
        // For now, just set a placeholder
        rttInterval = setInterval(() => {
          // RTT not available yet - would need to be exposed by tickframe
          setRtt(0);
        }, 1000);
      } catch (err) {
        console.error("Failed to connect:", err);
        setError(err instanceof Error ? err.message : "Connection failed");
      }
    };

    connect();

    // Cleanup on unmount
    return () => {
      if (rttInterval) clearInterval(rttInterval);
      keyboard.detach();
      sessionRef.current?.disconnect();
      sessionRef.current = null;
    };
  }, [
    gameId,
    roomId,
    playerId,
    config,
    options,
    canvasRef,
    mousePos,
    setStatus,
    setRtt,
    setError,
  ]);

  return sessionRef;
}
