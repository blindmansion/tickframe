// =============================================================================
// Server Entry Point
// =============================================================================
//
// This module exports server-specific helpers for running tickframe games.
//
// Usage:
//   import { ServerLoop, WebSocketServerTransport } from "tickframe/server";
//

// Transport
export {
  WebSocketServerTransport,
  MapConnectionRegistry,
} from "./transport";
export type { ConnectionRegistry, WebSocketSend } from "./transport";

// Game Loop
export { ServerLoop } from "./loop";
export type { ServerLoopOptions } from "./loop";
