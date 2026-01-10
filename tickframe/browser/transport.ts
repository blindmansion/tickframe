import type { ClientTransport } from "../network/transport";

// =============================================================================
// WebSocket Client Transport
// =============================================================================

/**
 * A ClientTransport implementation that wraps a browser WebSocket.
 *
 * This adapter handles the conversion between WebSocket's event-based API
 * and the transport interface expected by ClientRuntime.
 *
 * @example
 * ```ts
 * const ws = new WebSocket("wss://game.example.com/ws");
 * const transport = new WebSocketClientTransport(ws);
 *
 * // Wait for connection before creating runtime
 * await transport.waitForOpen();
 *
 * const client = createClientRuntime(definition, playerId, transport, ctx, config, options);
 * ```
 */
export class WebSocketClientTransport implements ClientTransport {
  private readonly ws: WebSocket;
  private readonly handlers: Set<(data: Uint8Array) => void> = new Set();
  private readonly boundOnMessage: (event: MessageEvent) => void;

  /**
   * Create a new WebSocketClientTransport.
   *
   * @param ws - The WebSocket instance to wrap. Can be in any ready state.
   */
  constructor(ws: WebSocket) {
    this.ws = ws;

    // Bind the message handler once to allow proper removal
    this.boundOnMessage = this.handleMessage.bind(this);

    // Ensure binary messages are received as ArrayBuffer
    this.ws.binaryType = "arraybuffer";

    // Listen for messages
    this.ws.addEventListener("message", this.boundOnMessage);
  }

  /**
   * Handle incoming WebSocket message and dispatch to registered handlers.
   */
  private handleMessage(event: MessageEvent): void {
    // Only handle binary messages
    if (!(event.data instanceof ArrayBuffer)) {
      return;
    }

    const data = new Uint8Array(event.data);
    for (const handler of this.handlers) {
      handler(data);
    }
  }

  /**
   * Send binary data to the server.
   *
   * @param data - The data to send.
   * @throws Error if the WebSocket is not in OPEN state.
   */
  send(data: Uint8Array | ArrayBuffer): void {
    if (this.ws.readyState !== WebSocket.OPEN) {
      throw new Error(
        `Cannot send: WebSocket is not open (readyState: ${this.ws.readyState})`
      );
    }
    this.ws.send(data);
  }

  /**
   * Register a message handler.
   *
   * @param event - Must be "message".
   * @param handler - Called when a binary message is received.
   */
  on(event: "message", handler: (data: Uint8Array) => void): void {
    if (event === "message") {
      this.handlers.add(handler);
    }
  }

  /**
   * Remove a message handler.
   *
   * @param event - Must be "message".
   * @param handler - The handler to remove.
   */
  off(event: "message", handler: (data: Uint8Array) => void): void {
    if (event === "message") {
      this.handlers.delete(handler);
    }
  }

  /**
   * Wait for the WebSocket to reach OPEN state.
   * Resolves immediately if already open.
   * Rejects if the connection fails or closes before opening.
   *
   * @returns A promise that resolves when the connection is open.
   */
  waitForOpen(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.ws.readyState === WebSocket.OPEN) {
        resolve();
        return;
      }

      if (
        this.ws.readyState === WebSocket.CLOSED ||
        this.ws.readyState === WebSocket.CLOSING
      ) {
        reject(new Error("WebSocket is already closed or closing"));
        return;
      }

      const onOpen = () => {
        cleanup();
        resolve();
      };

      const onError = (event: Event) => {
        cleanup();
        reject(new Error("WebSocket connection failed"));
      };

      const onClose = (event: CloseEvent) => {
        cleanup();
        reject(
          new Error(`WebSocket closed before opening: ${event.code} ${event.reason}`)
        );
      };

      const cleanup = () => {
        this.ws.removeEventListener("open", onOpen);
        this.ws.removeEventListener("error", onError);
        this.ws.removeEventListener("close", onClose);
      };

      this.ws.addEventListener("open", onOpen);
      this.ws.addEventListener("error", onError);
      this.ws.addEventListener("close", onClose);
    });
  }

  /**
   * Close the underlying WebSocket connection.
   *
   * @param code - Optional close code (default: 1000 for normal closure).
   * @param reason - Optional close reason.
   */
  close(code = 1000, reason?: string): void {
    this.ws.removeEventListener("message", this.boundOnMessage);
    this.handlers.clear();
    this.ws.close(code, reason);
  }

  /**
   * The current ready state of the underlying WebSocket.
   */
  get readyState(): number {
    return this.ws.readyState;
  }

  /**
   * Whether the WebSocket is currently open and ready to send/receive.
   */
  get isOpen(): boolean {
    return this.ws.readyState === WebSocket.OPEN;
  }
}
