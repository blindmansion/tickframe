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

/** Size of the timestamp field in ping/pong (8 bytes, float64) */
export const TIMESTAMP_SIZE = 8;

/** Total header size for state/input messages: type + tick */
export const GAME_MESSAGE_HEADER_SIZE = MESSAGE_TYPE_SIZE + TICK_SIZE;

/** Total size of ping/pong messages: type + timestamp */
export const PING_PONG_SIZE = MESSAGE_TYPE_SIZE + TIMESTAMP_SIZE;
