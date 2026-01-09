// =============================================================================
// Transport Interfaces
// =============================================================================

/**
 * A ClientTransport abstracts the underlying connection mechanism
 * (WebSocket, WebRTC, etc.) for sending and receiving binary data.
 *
 * Connection lifecycle (open, close, error) is handled externally.
 */
export interface ClientTransport {
  /**
   * Send binary data to the server.
   * @param data - The data to send.
   */
  send(data: Uint8Array | ArrayBuffer): void;

  /**
   * Register a message handler.
   * @param event - Must be "message".
   * @param handler - Called when a message is received.
   */
  on(event: "message", handler: (data: Uint8Array) => void): void;

  /**
   * Remove a message handler.
   * @param event - Must be "message".
   * @param handler - The handler to remove.
   */
  off(event: "message", handler: (data: Uint8Array) => void): void;
}

/**
 * A ServerTransport manages connections to multiple clients.
 * Message events include the player ID associated with each connection.
 *
 * Connection lifecycle (open, close, error) is handled externally
 * via ServerRuntime.playerJoined() and ServerRuntime.playerLeft().
 */
export interface ServerTransport {
  /**
   * Send binary data to a specific player.
   * @param playerId - The player to send to.
   * @param data - The data to send.
   */
  sendTo(playerId: string, data: Uint8Array | ArrayBuffer): void;

  /**
   * Send binary data to all connected players.
   * @param data - The data to send.
   */
  broadcast(data: Uint8Array | ArrayBuffer): void;

  /**
   * Register a message handler.
   * @param event - Must be "message".
   * @param handler - Called when a message is received from a player.
   */
  on(
    event: "message",
    handler: (playerId: string, data: Uint8Array) => void
  ): void;

  /**
   * Remove a message handler.
   * @param event - Must be "message".
   * @param handler - The handler to remove.
   */
  off(
    event: "message",
    handler: (playerId: string, data: Uint8Array) => void
  ): void;
}
