// =============================================================================
// Transport Interface
// =============================================================================

/**
 * Connection state of a transport.
 */
export type TransportState = "connecting" | "open" | "closing" | "closed";

/**
 * Events emitted by a client transport.
 */
export type ClientTransportEvents = {
  open: () => void;
  close: (code?: number, reason?: string) => void;
  error: (error: Error) => void;
  message: (data: Uint8Array) => void;
};

/**
 * Events emitted by a server transport.
 * Message events include the player ID associated with the connection.
 */
export type ServerTransportEvents = {
  open: () => void;
  close: (code?: number, reason?: string) => void;
  error: (error: Error) => void;
  message: (playerId: string, data: Uint8Array) => void;
};

/**
 * Base transport interface with common functionality.
 */
interface BaseTransport<Events> {
  /**
   * Current connection state.
   */
  readonly state: TransportState;

  /**
   * Send binary data over the transport.
   * @param data - The data to send.
   */
  send(data: Uint8Array | ArrayBuffer): void;

  /**
   * Close the transport connection.
   * @param code - Optional close code.
   * @param reason - Optional close reason.
   */
  close(code?: number, reason?: string): void;

  /**
   * Register an event handler.
   */
  on<E extends keyof Events>(event: E, handler: Events[E]): void;

  /**
   * Remove an event handler.
   */
  off<E extends keyof Events>(event: E, handler: Events[E]): void;
}

/**
 * A ClientTransport abstracts the underlying connection mechanism
 * (WebSocket, WebRTC, etc.) for sending and receiving binary data.
 */
export interface ClientTransport extends BaseTransport<ClientTransportEvents> {}

/**
 * A ServerTransport manages connections from multiple clients.
 * Message events include the player ID associated with each connection.
 */
export interface ServerTransport extends BaseTransport<ServerTransportEvents> {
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
}
