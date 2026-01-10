import {
  type FieldType,
  type InterpolateFn,
  type ValidateFn,
  ValidationError,
  textDecoder,
  textEncoder,
} from "./types";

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
// Nested (pass-through for schema composition)
// =============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function nested<S extends import("./schema").Schema<any>>(s: S): S {
  return s;
}
