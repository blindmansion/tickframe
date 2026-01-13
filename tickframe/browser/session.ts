import type { Clock } from "../clock";
import { DEFAULT_CLOCK } from "../clock";
import type { FieldType, Infer, Schema } from "../schema";
import type { ClientDefinition, RuntimeOptions } from "../runtime/types";
import { DEFAULT_RUNTIME_OPTIONS } from "../runtime/types";
import { createClientRuntime } from "../runtime/factory";
import type { ClientRuntime } from "../runtime/client";
import { WebSocketClientTransport } from "./transport";
import { ClientLoop } from "./loop";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Game Session
// =============================================================================

/**
 * Options for connecting to a game.
 */
export interface ConnectOptions<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The WebSocket URL to connect to.
   */
  url: string;

  /**
   * The client game definition.
   */
  game: ClientDefinition<S, I, C, RenderContext>;

  /**
   * The game configuration (typically fetched from platform via HTTP).
   */
  config: C;

  /**
   * The player ID for this client.
   */
  playerId: string;

  /**
   * The rendering context (e.g., CanvasRenderingContext2D).
   */
  renderContext: RenderContext;

  /**
   * Runtime options.
   * @default DEFAULT_RUNTIME_OPTIONS
   */
  options?: RuntimeOptions;

  /**
   * Clock for timing.
   * @default DEFAULT_CLOCK
   */
  clock?: Clock;

  /**
   * Callback to get the current input each tick.
   * If the game defines a `transformInput` function, this can return raw
   * browser input (any type). Otherwise, it should return the game's input type.
   * Return undefined to skip sending input for this tick.
   */
  onInput?: () => unknown;

  /**
   * Callback invoked after each render frame.
   */
  onFrame?: (alpha: number, dt: number) => void;

  /**
   * Callback invoked after each tick completes.
   */
  onTick?: (tick: number) => void;

  /**
   * Callback invoked when the connection closes.
   */
  onDisconnect?: (event: CloseEvent) => void;

  /**
   * Callback invoked on connection error.
   */
  onError?: (event: Event) => void;

  /**
   * How often to send ping messages in milliseconds.
   * @default 1000
   */
  pingInterval?: number;

  /**
   * Whether to automatically start the game loop after connecting.
   * @default true
   */
  autoStart?: boolean;
}

/**
 * A connected game session bundling transport, runtime, and loop.
 */
export interface GameSession<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
> {
  /**
   * The WebSocket transport.
   */
  transport: WebSocketClientTransport;

  /**
   * The client runtime.
   */
  runtime: ClientRuntime<S, I, C, RenderContext>;

  /**
   * The game loop.
   */
  loop: ClientLoop<S, I, C, RenderContext>;

  /**
   * Whether the WebSocket is currently connected.
   */
  readonly isConnected: boolean;

  /**
   * Whether the client has received initial state from the server.
   */
  readonly isReady: boolean;

  /**
   * Start the game loop (if not already started).
   */
  start(): void;

  /**
   * Stop the game loop.
   */
  stop(): void;

  /**
   * Pause the game loop.
   */
  pause(): void;

  /**
   * Resume the game loop.
   */
  resume(): void;

  /**
   * Disconnect from the server and stop the loop.
   *
   * @param code - Optional close code (default: 1000).
   * @param reason - Optional close reason.
   */
  disconnect(code?: number, reason?: string): void;
}

/**
 * Connect to a game server and create a fully-wired game session.
 *
 * This is a high-level convenience function that:
 * 1. Creates a WebSocket connection
 * 2. Waits for the connection to open
 * 3. Creates the client runtime
 * 4. Creates the game loop
 * 5. Optionally starts the loop automatically
 *
 * @example
 * ```ts
 * // Fetch config from platform
 * const { config, playerId } = await fetch("/api/game/join").then(r => r.json());
 *
 * // Connect to game
 * const session = await connectToGame({
 *   url: "wss://game.example.com/ws",
 *   game: toClientDefinition(myGame),
 *   config,
 *   playerId,
 *   renderContext: canvas.getContext("2d")!,
 *   onInput: () => ({
 *     moveX: keyboard.isDown("ArrowRight") ? 1 : keyboard.isDown("ArrowLeft") ? -1 : 0,
 *     fire: keyboard.isDown(" "),
 *   }),
 *   onDisconnect: () => {
 *     console.log("Disconnected from server");
 *   },
 * });
 *
 * // Game loop starts automatically
 *
 * // Later, to disconnect
 * session.disconnect();
 * ```
 *
 * @param options - Connection options.
 * @returns A promise that resolves to the connected game session.
 * @throws Error if the WebSocket connection fails.
 */
export async function connectToGame<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  RenderContext
>(
  options: ConnectOptions<S, I, C, RenderContext>
): Promise<GameSession<S, I, C, RenderContext>> {
  const {
    url,
    game,
    config,
    playerId,
    renderContext,
    options: runtimeOptions = DEFAULT_RUNTIME_OPTIONS,
    clock = DEFAULT_CLOCK,
    onInput,
    onFrame,
    onTick,
    onDisconnect,
    onError,
    pingInterval,
    autoStart = true,
  } = options;

  // Create WebSocket and transport
  const ws = new WebSocket(url);
  const transport = new WebSocketClientTransport(ws);

  // Set up disconnect/error handlers
  if (onDisconnect) {
    ws.addEventListener("close", onDisconnect);
  }
  if (onError) {
    ws.addEventListener("error", onError);
  }

  // Wait for connection to open
  await transport.waitForOpen();

  // Create runtime
  const runtime = createClientRuntime(
    game,
    playerId,
    transport,
    renderContext,
    config,
    runtimeOptions
  );

  // Create loop
  const loop = new ClientLoop({
    runtime,
    clock,
    onInput,
    onFrame,
    onTick,
    pingInterval,
  });

  // Build session object
  const session: GameSession<S, I, C, RenderContext> = {
    transport,
    runtime,
    loop,

    get isConnected(): boolean {
      return transport.isOpen;
    },

    get isReady(): boolean {
      return runtime.isReady;
    },

    start(): void {
      if (!loop.isRunning) {
        loop.start();
      }
    },

    stop(): void {
      loop.stop();
    },

    pause(): void {
      loop.pause();
    },

    resume(): void {
      loop.resume();
    },

    disconnect(code = 1000, reason?: string): void {
      loop.stop();
      transport.close(code, reason);
    },
  };

  // Auto-start if requested
  if (autoStart) {
    session.start();
  }

  return session;
}
