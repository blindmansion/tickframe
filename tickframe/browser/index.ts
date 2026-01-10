// =============================================================================
// Browser Entry Point
// =============================================================================
//
// This module exports browser-specific helpers for running tickframe games.
//
// Usage:
//   import { connectToGame, ClientLoop, KeyboardState } from "tickframe/browser";
//

// Transport
export { WebSocketClientTransport } from "./transport";

// Game Loop
export { ClientLoop } from "./loop";
export type { ClientLoopOptions } from "./loop";

// Input
export { InputCollector, KeyboardState } from "./input";
export type { InputCollectorOptions } from "./input";

// Session
export { connectToGame } from "./session";
export type { ConnectOptions, GameSession } from "./session";
