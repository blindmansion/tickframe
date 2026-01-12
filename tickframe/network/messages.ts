// =============================================================================
// Message Types
// =============================================================================

/**
 * Message type identifiers for the network protocol.
 * Each message starts with a 1-byte type header.
 */
export const MessageType = {
  /** Server → Client: Game state snapshot */
  STATE: 0x00,
  /** Client → Server: Player input */
  INPUT: 0x01,
  /** Either direction: Ping request */
  PING: 0x02,
  /** Either direction: Pong response */
  PONG: 0x03,
} as const;

export type MessageTypeValue = (typeof MessageType)[keyof typeof MessageType];

// =============================================================================
// Message Layout Constants
// =============================================================================

/** Size of the message type header (1 byte) */
export const MESSAGE_TYPE_SIZE = 1;

/** Size of the tick field (4 bytes, uint32) */
export const TICK_SIZE = 4;

/** Size of the timestamp field (8 bytes, float64) */
export const TIMESTAMP_SIZE = 8;

/** Total header size for state/input messages: type + tick + timestamp */
export const GAME_MESSAGE_HEADER_SIZE = MESSAGE_TYPE_SIZE + TICK_SIZE + TIMESTAMP_SIZE;

/** Total size of ping/pong messages: type + timestamp */
export const PING_PONG_SIZE = MESSAGE_TYPE_SIZE + TIMESTAMP_SIZE;

// =============================================================================
// Send Buffer
// =============================================================================

/**
 * A reusable buffer for encoding outgoing messages.
 * Manages a Uint8Array and its associated DataView, growing as needed.
 */
export class SendBuffer {
  private buffer: Uint8Array;
  private view: DataView;

  constructor(initialSize = 4096) {
    this.buffer = new Uint8Array(initialSize);
    this.view = new DataView(this.buffer.buffer);
  }

  /**
   * Ensure the buffer can hold at least `minSize` bytes.
   * Grows the buffer if necessary (doubling or to minSize, whichever is larger).
   */
  ensureCapacity(minSize: number): void {
    if (minSize <= this.buffer.length) return;
    const newSize = Math.max(minSize, this.buffer.length * 2);
    this.buffer = new Uint8Array(newSize);
    this.view = new DataView(this.buffer.buffer);
  }

  /** The underlying byte array. */
  get bytes(): Uint8Array {
    return this.buffer;
  }

  /** The DataView for writing structured data. */
  get dataView(): DataView {
    return this.view;
  }

  /** Get a subarray of the buffer (zero-copy view). */
  slice(start: number, end: number): Uint8Array {
    return this.buffer.subarray(start, end);
  }
}

// =============================================================================
// Message Header Helpers
// =============================================================================

/**
 * Write a game message header (STATE or INPUT).
 * Format: [type: uint8][tick: uint32][timestamp: float64]
 */
export function writeGameHeader(
  view: DataView,
  type: MessageTypeValue,
  tick: number,
  timestamp: number
): void {
  view.setUint8(0, type);
  view.setUint32(MESSAGE_TYPE_SIZE, tick, true);
  view.setFloat64(MESSAGE_TYPE_SIZE + TICK_SIZE, timestamp, true);
}

/**
 * Read a game message header (STATE or INPUT).
 * Returns the message type, tick number, and timestamp.
 */
export function readGameHeader(view: DataView): {
  type: MessageTypeValue;
  tick: number;
  timestamp: number;
} {
  return {
    type: view.getUint8(0) as MessageTypeValue,
    tick: view.getUint32(MESSAGE_TYPE_SIZE, true),
    timestamp: view.getFloat64(MESSAGE_TYPE_SIZE + TICK_SIZE, true),
  };
}

/**
 * Write a ping or pong message.
 * Format: [type: uint8][timestamp: float64]
 */
export function writePingPong(
  view: DataView,
  type: typeof MessageType.PING | typeof MessageType.PONG,
  timestamp: number
): void {
  view.setUint8(0, type);
  view.setFloat64(MESSAGE_TYPE_SIZE, timestamp, true);
}

/**
 * Read the timestamp from a ping or pong message.
 * Assumes the message type byte has already been verified.
 */
export function readPingPongTimestamp(view: DataView): number {
  return view.getFloat64(MESSAGE_TYPE_SIZE, true);
}
