// =============================================================================
// Field Tags
// =============================================================================

/**
 * Tags that control field visibility, mutability, and netcode behavior.
 *
 * - `clientAuth`: Client is authoritative - server cannot modify in tick
 * - `secret`: Server-only, never synced to clients
 * - `renderOnly`: Only visible/mutable in render loop, not synced
 * - `predicted`: Client predicts this field (for client-side prediction)
 * - `interpolated`: Smooth interpolation between snapshots
 */
export type FieldTags = {
  clientAuth?: true;
  secret?: true;
  renderOnly?: true;
  predicted?: true;
  interpolated?: true;
};

/** Empty tags - the default for untagged fields */
// Using a simple empty object, not Record<string, never>, because
// intersecting Record<string, never> with { tag: true } creates conflicts.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export type EmptyTags = {};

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

/**
 * Base field type interface for encoding, decoding, and validation.
 */
export type FieldType<T, Tags extends FieldTags = EmptyTags> = {
  readonly _type: T;
  readonly _tags: Tags;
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

  // Tag builder methods
  /**
   * Mark this field as client-authoritative.
   * Server cannot modify this field in tick; only client can modify.
   */
  clientAuth(): FieldType<T, Tags & { clientAuth: true }>;
  /**
   * Mark this field as secret (server-only).
   * This field will not be synced to clients.
   */
  secret(): FieldType<T, Tags & { secret: true }>;
  /**
   * Mark this field as render-only.
   * This field is only visible/mutable in the render loop, not synced over network.
   */
  renderOnly(): FieldType<T, Tags & { renderOnly: true }>;
  /**
   * Mark this field as predicted.
   * Client will predict this field's value during client-side prediction.
   */
  predicted(): FieldType<T, Tags & { predicted: true }>;
  /**
   * Mark this field for automatic interpolation.
   * The runtime will interpolate this field between snapshots for smooth rendering.
   */
  interpolated(): FieldType<T, Tags & { interpolated: true }>;
};

// =============================================================================
// Type Inference Helpers
// =============================================================================

/** Infer the value type from a field type */
export type Infer<T extends FieldType<unknown, FieldTags>> = T["_type"];

/** Infer the tags from a field type */
export type InferTags<T extends FieldType<unknown, FieldTags>> = T["_tags"];

/** Helper to check if a field has a specific tag */
export type HasTag<F extends FieldType<unknown, FieldTags>, Tag extends keyof FieldTags> =
  F["_tags"] extends { [K in Tag]: true } ? true : false;

// =============================================================================
// Any Field Type (for containers and schema)
// =============================================================================

/** Any field type with any tags - useful for generic constraints */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyField = FieldType<any, any>;
