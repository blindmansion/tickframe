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

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export type InterpolateFn<T> = (a: T, b: T, t: number) => T;
export type ValidateFn<T> = (value: T) => boolean;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyInterpolateFn = (a: any, b: any, t: number) => any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyValidateFn = (value: any) => boolean;

type FieldKind = "number" | "string" | "boolean" | "array" | "object" | "map";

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
// Number Field
// =============================================================================

class NumberField implements FieldType<number> {
  readonly _type!: number;
  readonly _kind = "number" as const;
  readonly size = 8;
  _interpolate?: InterpolateFn<number>;
  _validate?: ValidateFn<number>;
  _validateMessage?: string;

  encode(
    value: number,
    view: DataView,
    _bytes: Uint8Array,
    offset: number
  ): number {
    view.setFloat64(offset, value, true);
    return 8;
  }

  decode(
    view: DataView,
    _bytes: Uint8Array,
    offset: number
  ): { value: number; bytesRead: number } {
    return { value: view.getFloat64(offset, true), bytesRead: 8 };
  }

  calcSize(_value: number): number {
    return 8;
  }

  validate(value: unknown): value is number {
    if (typeof value !== "number" || Number.isNaN(value)) {
      return false;
    }
    return this._validate ? this._validate(value) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is number {
    if (typeof value !== "number") {
      throw new ValidationError(path, "number", value);
    }
    if (Number.isNaN(value)) {
      throw new ValidationError(path, "number (not NaN)", value);
    }
    if (this._validate && !this._validate(value)) {
      const expected = this._validateMessage ?? "number passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<number>): NumberField {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<number>, message?: string): NumberField {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

export function number(): NumberField {
  return new NumberField();
}

// =============================================================================
// String Field
// =============================================================================

class StringField implements FieldType<string> {
  readonly _type!: string;
  readonly _kind = "string" as const;
  readonly size = null; // Variable size
  _interpolate?: InterpolateFn<string>;
  _validate?: ValidateFn<string>;
  _validateMessage?: string;

  encode(
    value: string,
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): number {
    const result = textEncoder.encodeInto(value, bytes.subarray(offset + 4));
    view.setUint32(offset, result.written!, true);
    return 4 + result.written!;
  }

  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: string; bytesRead: number } {
    const len = view.getUint32(offset, true);
    const strBytes = bytes.subarray(offset + 4, offset + 4 + len);
    return { value: textDecoder.decode(strBytes), bytesRead: 4 + len };
  }

  calcSize(value: string): number {
    return 4 + textEncoder.encode(value).length;
  }

  validate(value: unknown): value is string {
    if (typeof value !== "string") {
      return false;
    }
    return this._validate ? this._validate(value) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is string {
    if (typeof value !== "string") {
      throw new ValidationError(path, "string", value);
    }
    if (this._validate && !this._validate(value)) {
      const expected = this._validateMessage ?? "string passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<string>): StringField {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<string>, message?: string): StringField {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

export function string(): StringField {
  return new StringField();
}

// =============================================================================
// Boolean Field
// =============================================================================

class BooleanField implements FieldType<boolean> {
  readonly _type!: boolean;
  readonly _kind = "boolean" as const;
  readonly size = 1;
  _interpolate?: InterpolateFn<boolean>;
  _validate?: ValidateFn<boolean>;
  _validateMessage?: string;

  encode(
    value: boolean,
    view: DataView,
    _bytes: Uint8Array,
    offset: number
  ): number {
    view.setUint8(offset, value ? 1 : 0);
    return 1;
  }

  decode(
    view: DataView,
    _bytes: Uint8Array,
    offset: number
  ): { value: boolean; bytesRead: number } {
    return { value: view.getUint8(offset) !== 0, bytesRead: 1 };
  }

  calcSize(_value: boolean): number {
    return 1;
  }

  validate(value: unknown): value is boolean {
    if (typeof value !== "boolean") {
      return false;
    }
    return this._validate ? this._validate(value) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is boolean {
    if (typeof value !== "boolean") {
      throw new ValidationError(path, "boolean", value);
    }
    if (this._validate && !this._validate(value)) {
      const expected = this._validateMessage ?? "boolean passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<boolean>): BooleanField {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<boolean>, message?: string): BooleanField {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

export function boolean(): BooleanField {
  return new BooleanField();
}

// =============================================================================
// Array Field
// =============================================================================

class ArrayField<T> implements FieldType<T[]> {
  readonly _type!: T[];
  readonly _kind = "array" as const;
  readonly size = null; // Variable size
  readonly _item: FieldType<T>;
  _interpolate?: InterpolateFn<T[]>;
  _validate?: ValidateFn<T[]>;
  _validateMessage?: string;

  constructor(itemField: FieldType<T>) {
    this._item = itemField;
  }

  encode(
    value: T[],
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): number {
    const start = offset;
    view.setUint32(offset, value.length, true);
    offset += 4;
    for (const item of value) {
      offset += this._item.encode(item, view, bytes, offset);
    }
    return offset - start;
  }

  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: T[]; bytesRead: number } {
    const len = view.getUint32(offset, true);
    let bytesRead = 4;
    const arr: T[] = [];
    for (let i = 0; i < len; i++) {
      const decoded = this._item.decode(view, bytes, offset + bytesRead);
      arr.push(decoded.value);
      bytesRead += decoded.bytesRead;
    }
    return { value: arr, bytesRead };
  }

  calcSize(value: T[]): number {
    let size = 4;
    for (const item of value) {
      size += this._item.calcSize(item);
    }
    return size;
  }

  validate(value: unknown): value is T[] {
    if (!Array.isArray(value)) {
      return false;
    }
    // Validate each item
    for (const item of value) {
      if (!this._item.validate(item)) {
        return false;
      }
    }
    // Run custom validator if present
    return this._validate ? this._validate(value as T[]) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is T[] {
    if (!Array.isArray(value)) {
      throw new ValidationError(path, "array", value);
    }
    // Validate each item with indexed path
    for (let i = 0; i < value.length; i++) {
      this._item.assertValid(value[i], `${path}[${i}]`);
    }
    // Run custom validator if present
    if (this._validate && !this._validate(value as T[])) {
      const expected = this._validateMessage ?? "array passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<T[]>): ArrayField<T> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<T[]>, message?: string): ArrayField<T> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

export function array<F extends FieldType<unknown>>(
  itemField: F
): ArrayField<F["_type"]> {
  return new ArrayField(itemField as FieldType<F["_type"]>);
}

// =============================================================================
// Map Field
// =============================================================================

class MapField<V> implements FieldType<Map<string, V>> {
  readonly _type!: Map<string, V>;
  readonly _kind = "map" as const;
  readonly size = null; // Variable size
  readonly _value: FieldType<V>;
  _interpolate?: InterpolateFn<Map<string, V>>;
  _validate?: ValidateFn<Map<string, V>>;
  _validateMessage?: string;

  constructor(valueField: FieldType<V>) {
    this._value = valueField;
  }

  encode(
    value: Map<string, V>,
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): number {
    const start = offset;
    view.setUint32(offset, value.size, true);
    offset += 4;

    // Sort keys for deterministic encoding
    const sortedKeys = [...value.keys()].sort();
    for (const key of sortedKeys) {
      // Encode key (string)
      const keyResult = textEncoder.encodeInto(key, bytes.subarray(offset + 4));
      view.setUint32(offset, keyResult.written!, true);
      offset += 4 + keyResult.written!;

      // Encode value
      offset += this._value.encode(value.get(key)!, view, bytes, offset);
    }
    return offset - start;
  }

  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: Map<string, V>; bytesRead: number } {
    const count = view.getUint32(offset, true);
    let bytesRead = 4;
    const result = new Map<string, V>();

    for (let i = 0; i < count; i++) {
      // Decode key (string)
      const keyLen = view.getUint32(offset + bytesRead, true);
      bytesRead += 4;
      const keyBytes = bytes.subarray(
        offset + bytesRead,
        offset + bytesRead + keyLen
      );
      const key = textDecoder.decode(keyBytes);
      bytesRead += keyLen;

      // Decode value
      const decoded = this._value.decode(view, bytes, offset + bytesRead);
      result.set(key, decoded.value);
      bytesRead += decoded.bytesRead;
    }
    return { value: result, bytesRead };
  }

  calcSize(value: Map<string, V>): number {
    let size = 4; // count
    for (const [key, val] of value) {
      size += 4 + textEncoder.encode(key).length; // key
      size += this._value.calcSize(val); // value
    }
    return size;
  }

  validate(value: unknown): value is Map<string, V> {
    if (!(value instanceof Map)) {
      return false;
    }
    // Validate each entry
    for (const [key, val] of value) {
      if (typeof key !== "string") {
        return false;
      }
      if (!this._value.validate(val)) {
        return false;
      }
    }
    // Run custom validator if present
    return this._validate ? this._validate(value as Map<string, V>) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is Map<string, V> {
    if (!(value instanceof Map)) {
      throw new ValidationError(path, "Map", value);
    }
    // Validate each entry with keyed path
    for (const [key, val] of value) {
      if (typeof key !== "string") {
        throw new ValidationError(
          path ? `${path}[key]` : "[key]",
          "string key",
          key
        );
      }
      this._value.assertValid(val, path ? `${path}["${key}"]` : `["${key}"]`);
    }
    // Run custom validator if present
    if (this._validate && !this._validate(value as Map<string, V>)) {
      const expected = this._validateMessage ?? "Map passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Map<string, V>>): MapField<V> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Map<string, V>>, message?: string): MapField<V> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

/**
 * Creates a Map field type with string keys and values of the given type.
 * Maps are encoded with sorted keys for deterministic serialization.
 *
 * @example
 * ```ts
 * const playerSchema = schema({ x: number(), y: number() });
 * const gameSchema = schema({
 *   players: map(playerSchema), // Map<string, { x: number, y: number }>
 * });
 * ```
 */
export function map<F extends FieldType<unknown>>(
  valueField: F
): MapField<F["_type"]> {
  return new MapField(valueField as FieldType<F["_type"]>);
}

// =============================================================================
// State Schema (Object) Field
// =============================================================================

type SchemaFields = Record<string, FieldType<unknown>>;

type InferFields<S extends SchemaFields> = {
  [K in keyof S]: S[K]["_type"];
};

// Prettify for better hover display
type Prettify<T> = { [K in keyof T]: T[K] } & {};

export class Schema<S extends SchemaFields>
  implements FieldType<Prettify<InferFields<S>>>
{
  readonly _type!: Prettify<InferFields<S>>;
  readonly _kind = "object" as const;
  readonly size: number | null;
  readonly _fields: S;
  readonly _interpolate?: InterpolateFn<Prettify<InferFields<S>>>;
  readonly _validate?: ValidateFn<Prettify<InferFields<S>>>;
  readonly _validateMessage?: string;
  private readonly fieldEntries: [string, FieldType<unknown>][];

  constructor(fields: S) {
    this._fields = fields;
    this.fieldEntries = Object.entries(fields).sort(([a], [b]) =>
      a.localeCompare(b)
    );

    // Calculate total size (null if any field is variable size)
    let totalSize: number | null = 0;
    for (const [, field] of this.fieldEntries) {
      if (field.size === null) {
        totalSize = null;
        break;
      }
      totalSize += field.size;
    }
    this.size = totalSize;
  }

  encode(
    value: Prettify<InferFields<S>>,
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): number {
    const start = offset;
    for (const [key, field] of this.fieldEntries) {
      offset += field.encode(
        (value as Record<string, unknown>)[key],
        view,
        bytes,
        offset
      );
    }
    return offset - start;
  }

  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: Prettify<InferFields<S>>; bytesRead: number } {
    const result: Record<string, unknown> = {};
    let bytesRead = 0;
    for (const [key, field] of this.fieldEntries) {
      const decoded = field.decode(view, bytes, offset + bytesRead);
      result[key] = decoded.value;
      bytesRead += decoded.bytesRead;
    }
    return { value: result as Prettify<InferFields<S>>, bytesRead };
  }

  calcSize(value: Prettify<InferFields<S>>): number {
    let size = 0;
    for (const [key, field] of this.fieldEntries) {
      size += field.calcSize((value as Record<string, unknown>)[key]);
    }
    return size;
  }

  validate(value: unknown): value is Prettify<InferFields<S>> {
    if (typeof value !== "object" || value === null) {
      return false;
    }

    const obj = value as Record<string, unknown>;

    // Validate each field recursively
    for (const [key, field] of this.fieldEntries) {
      if (!(key in obj)) {
        return false;
      }
      if (!field.validate(obj[key])) {
        return false;
      }
    }

    // Run custom validator if present
    return this._validate
      ? this._validate(value as Prettify<InferFields<S>>)
      : true;
  }

  assertValid(
    value: unknown,
    path = ""
  ): asserts value is Prettify<InferFields<S>> {
    if (typeof value !== "object" || value === null) {
      throw new ValidationError(path, "object", value);
    }

    const obj = value as Record<string, unknown>;

    // Validate each field recursively with path
    for (const [key, field] of this.fieldEntries) {
      const fieldPath = path ? `${path}.${key}` : key;
      if (!(key in obj)) {
        throw new ValidationError(fieldPath, field._kind, undefined);
      }
      const f: FieldType<unknown> = field;
      f.assertValid(obj[key], fieldPath);
    }

    // Run custom validator if present
    if (this._validate && !this._validate(value as Prettify<InferFields<S>>)) {
      const expected = this._validateMessage ?? "object passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Prettify<InferFields<S>>>): Schema<S> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Prettify<InferFields<S>>>, message?: string): Schema<S> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  /** Get a field schema by key (for interpolation walking) */
  getField(key: string): FieldType<unknown> | undefined {
    return this._fields[key];
  }

  /** Get all field keys (sorted) */
  getFieldKeys(): string[] {
    return this.fieldEntries.map(([k]) => k);
  }
}

export function schema<S extends SchemaFields>(fields: S): Schema<S> {
  return new Schema(fields);
}

// =============================================================================
// Nested (pass-through for schema composition)
// =============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function nested<S extends Schema<any>>(s: S): S {
  return s;
}

// =============================================================================
// Ref Field (typed reference to an entity)
// =============================================================================

/**
 * A branded string type that indicates a reference to an entity of type T.
 * At runtime this is just a string (the entity's ID), but TypeScript
 * carries the type information for better tooling and documentation.
 */
export type Ref<T> = string & { readonly __refTarget?: T };

/**
 * RefField is a string field that carries type information about what
 * entity type it references. Serializes identically to StringField.
 */
class RefField<T> implements FieldType<Ref<T>> {
  readonly _type!: Ref<T>;
  readonly _kind = "string" as const; // Same as string for interpolation
  readonly size = null; // Variable size
  readonly _refTarget!: T; // Phantom type for the referenced entity type
  _interpolate?: InterpolateFn<Ref<T>>;
  _validate?: ValidateFn<Ref<T>>;
  _validateMessage?: string;

  // Delegate to string encoding/decoding
  encode(
    value: Ref<T>,
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): number {
    const result = textEncoder.encodeInto(value, bytes.subarray(offset + 4));
    view.setUint32(offset, result.written!, true);
    return 4 + result.written!;
  }

  decode(
    view: DataView,
    bytes: Uint8Array,
    offset: number
  ): { value: Ref<T>; bytesRead: number } {
    const len = view.getUint32(offset, true);
    const strBytes = bytes.subarray(offset + 4, offset + 4 + len);
    return { value: textDecoder.decode(strBytes) as Ref<T>, bytesRead: 4 + len };
  }

  calcSize(value: Ref<T>): number {
    return 4 + textEncoder.encode(value).length;
  }

  validate(value: unknown): value is Ref<T> {
    if (typeof value !== "string") {
      return false;
    }
    return this._validate ? this._validate(value as Ref<T>) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is Ref<T> {
    if (typeof value !== "string") {
      throw new ValidationError(path, "string (ref)", value);
    }
    if (this._validate && !this._validate(value as Ref<T>)) {
      const expected = this._validateMessage ?? "ref passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Ref<T>>): RefField<T> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Ref<T>>, message?: string): RefField<T> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }
}

/**
 * Creates a reference field that points to an entity of the given schema type.
 * At runtime this is just a string (the entity's ID), but TypeScript knows
 * what type of entity the string references.
 *
 * @example
 * ```ts
 * const playerSchema = schema({ x: number(), y: number() });
 * const projectileSchema = schema({
 *   ownerId: ref(playerSchema),  // TypeScript knows this refs a Player
 *   x: number(),
 *   y: number(),
 * });
 *
 * // Usage:
 * const owner = state.players.get(projectile.ownerId);
 * // TypeScript: projectile.ownerId is Ref<{ x: number, y: number }>
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function ref<S extends Schema<any>>(_target: S): RefField<Infer<S>> {
  return new RefField<Infer<S>>();
}

// =============================================================================
// Type Inference Helper
// =============================================================================

export type Infer<T extends FieldType<unknown>> = T["_type"];
