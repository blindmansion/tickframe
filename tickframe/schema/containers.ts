import {
  type AnyField,
  type EmptyTags,
  type FieldTags,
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

/**
 * ArrayField contains an array of items.
 * The ItemField type parameter preserves the full field type including tags.
 */
export class ArrayField<T, ItemField extends AnyField, Tags extends FieldTags = EmptyTags>
  implements FieldType<T[], Tags>
{
  readonly _type!: T[];
  readonly _tags: Tags = {} as Tags;
  readonly _kind = "array" as const;
  readonly size = null; // Variable size
  readonly _item: ItemField;
  readonly _predictField?: string; // Field name on items that holds owner ID
  _interpolate?: InterpolateFn<T[]>;
  _validate?: ValidateFn<T[]>;
  _validateMessage?: string;

  constructor(itemField: ItemField) {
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

  interpolate(fn: InterpolateFn<T[]>): ArrayField<T, ItemField, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<T[]>, message?: string): ArrayField<T, ItemField, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): ArrayField<T, ItemField, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): ArrayField<T, ItemField, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): ArrayField<T, ItemField, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  /**
   * Mark array items as owned/predicted by the value of a field on each item.
   * The specified field should contain a player ID string.
   * 
   * Ownership implies prediction: the owning player's client predicts
   * these items, while other players interpolate toward server state.
   * 
   * @param field - The name of the field on each item that holds the owner's player ID
   * 
   * @example
   * ```ts
   * const projectileSchema = schema({
   *   ownerId: string(),  // Owner player ID
   *   x: number().interpolate(lerp),
   *   y: number().interpolate(lerp),
   * });
   * 
   * const gameSchema = schema({
   *   projectiles: array(projectileSchema).predict('ownerId'),
   * });
   * ```
   */
  predict(field: string): ArrayField<T, ItemField, Tags> {
    const clone = Object.create(this);
    clone._predictField = field;
    return clone;
  }
}

export function array<F extends AnyField>(
  itemField: F
): ArrayField<F["_type"], F, EmptyTags> {
  return new ArrayField<F["_type"], F, EmptyTags>(itemField);
}

// =============================================================================
// Map Field
// =============================================================================

/**
 * MapField contains a Map with string keys and typed values.
 * The ValueField type parameter preserves the full field type including tags.
 */
export class MapField<V, ValueField extends AnyField, Tags extends FieldTags = EmptyTags>
  implements FieldType<Map<string, V>, Tags>
{
  readonly _type!: Map<string, V>;
  readonly _tags: Tags = {} as Tags;
  readonly _kind = "map" as const;
  readonly size = null; // Variable size
  readonly _value: ValueField;
  readonly _predictKeys?: boolean; // Keys are owner IDs
  readonly _predictField?: string; // Field name on values that holds owner ID
  _interpolate?: InterpolateFn<Map<string, V>>;
  _validate?: ValidateFn<Map<string, V>>;
  _validateMessage?: string;

  constructor(valueField: ValueField) {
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

  interpolate(fn: InterpolateFn<Map<string, V>>): MapField<V, ValueField, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Map<string, V>>, message?: string): MapField<V, ValueField, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): MapField<V, ValueField, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): MapField<V, ValueField, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): MapField<V, ValueField, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  /**
   * Mark map entries as owned/predicted.
   * 
   * Two modes:
   * - `predict()` - Keys are owner IDs (each entry is owned by its key)
   * - `predict('fieldName')` - Values have a field that holds the owner ID
   * 
   * Ownership implies prediction: the owning player's client predicts
   * entries they own, while other players interpolate toward server state.
   * 
   * @param field - Optional. The name of the field on each value that holds
   *                the owner's player ID. If omitted, keys are treated as owner IDs.
   * 
   * @example
   * ```ts
   * // Keys are owner IDs (typical for players map)
   * const gameSchema = schema({
   *   players: map(playerSchema).predict(),
   * });
   * // Runtime knows: players.get("player-1") is owned by "player-1"
   * 
   * // Values have an owner ID field (typical for projectiles)
   * const projectileSchema = schema({
   *   ownerId: string(),
   *   x: number(),
   * });
   * const gameSchema = schema({
   *   projectiles: map(projectileSchema).predict('ownerId'),
   * });
   * ```
   */
  predict(field?: string): MapField<V, ValueField, Tags> {
    const clone = Object.create(this);
    if (field !== undefined) {
      clone._predictField = field;
    } else {
      clone._predictKeys = true;
    }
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
export function map<F extends AnyField>(
  valueField: F
): MapField<F["_type"], F, EmptyTags> {
  return new MapField<F["_type"], F, EmptyTags>(valueField);
}

// =============================================================================
// Nested (pass-through for schema composition)
// =============================================================================

/**
 * Pass-through for nested schema composition.
 * Simply returns the schema as-is, preserving all type information including tags.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function nested<S extends import("./schema").Schema<any, any>>(s: S): S {
  return s;
}
