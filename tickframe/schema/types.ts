// =============================================================================
// Validation Error
// =============================================================================

/**
 * Error thrown when schema validation fails.
 * Contains the path to the invalid field and a descriptive message.
 */
export class ValidationError extends Error {
  constructor(
    public readonly path: string,
    public readonly expected: string,
    public readonly actual: unknown
  ) {
    const actualStr = formatValue(actual);
    const pathStr = path || "(root)";
    super(`${pathStr}: expected ${expected}, got ${actualStr}`);
    this.name = "ValidationError";
  }
}

/** Format a value for error messages */
function formatValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "undefined";
  if (Number.isNaN(value)) return "NaN";
  if (typeof value === "string")
    return `"${value.length > 50 ? value.slice(0, 50) + "..." : value}"`;
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value)) return `array (length ${value.length})`;
  if (value instanceof Map) return `Map (size ${value.size})`;
  if (typeof value === "object") return "object";
  return typeof value;
}

// =============================================================================
// Field Type Interface
// =============================================================================

export const textEncoder = new TextEncoder();
export const textDecoder = new TextDecoder();

export type InterpolateFn<T> = (a: T, b: T, t: number) => T;
export type ValidateFn<T> = (value: T) => boolean;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyInterpolateFn = (a: any, b: any, t: number) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyValidateFn = (value: any) => boolean;

export type FieldKind = "number" | "string" | "boolean" | "array" | "object" | "map";

export type FieldType<T> = {
  readonly _type: T;
  readonly _kind: FieldKind;
  readonly size: number | null; // null = variable size
  readonly _interpolate?: AnyInterpolateFn;
  readonly _validate?: AnyValidateFn;
  encode(value: T, view: DataView, bytes: Uint8Array, offset: number): number;
  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: T; bytesRead: number };
  calcSize(value: T): number;
  validate(value: unknown): value is T;
  /**
   * Validate the value and throw a descriptive ValidationError if invalid.
   * @param value - The value to validate.
   * @param path - The path to this field (for error messages).
   * @throws {ValidationError} If the value is invalid.
   */
  assertValid(value: unknown, path?: string): asserts value is T;
};

// =============================================================================
// Type Inference Helper
// =============================================================================

export type Infer<T extends FieldType<unknown>> = T["_type"];
