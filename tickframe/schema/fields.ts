import {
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
// Number Field
// =============================================================================

class NumberField<Tags extends FieldTags = EmptyTags>
  implements FieldType<number, Tags>
{
  readonly _type!: number;
  readonly _tags: Tags = {} as Tags;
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

  interpolate(fn: InterpolateFn<number>): NumberField<Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<number>, message?: string): NumberField<Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): NumberField<Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): NumberField<Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): NumberField<Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  predicted(): NumberField<Tags & { predicted: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, predicted: true };
    return clone;
  }

  interpolated(): NumberField<Tags & { interpolated: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, interpolated: true };
    return clone;
  }
}

export function number(): NumberField<EmptyTags> {
  return new NumberField();
}

// =============================================================================
// String Field
// =============================================================================

class StringField<Tags extends FieldTags = EmptyTags>
  implements FieldType<string, Tags>
{
  readonly _type!: string;
  readonly _tags: Tags = {} as Tags;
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

  interpolate(fn: InterpolateFn<string>): StringField<Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<string>, message?: string): StringField<Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): StringField<Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): StringField<Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): StringField<Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  predicted(): StringField<Tags & { predicted: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, predicted: true };
    return clone;
  }

  interpolated(): StringField<Tags & { interpolated: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, interpolated: true };
    return clone;
  }
}

export function string(): StringField<EmptyTags> {
  return new StringField();
}

// =============================================================================
// Boolean Field
// =============================================================================

class BooleanField<Tags extends FieldTags = EmptyTags>
  implements FieldType<boolean, Tags>
{
  readonly _type!: boolean;
  readonly _tags: Tags = {} as Tags;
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

  interpolate(fn: InterpolateFn<boolean>): BooleanField<Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<boolean>, message?: string): BooleanField<Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): BooleanField<Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): BooleanField<Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): BooleanField<Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  predicted(): BooleanField<Tags & { predicted: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, predicted: true };
    return clone;
  }

  interpolated(): BooleanField<Tags & { interpolated: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, interpolated: true };
    return clone;
  }
}

export function boolean(): BooleanField<EmptyTags> {
  return new BooleanField();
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
class RefField<T, Tags extends FieldTags = EmptyTags>
  implements FieldType<Ref<T>, Tags>
{
  readonly _type!: Ref<T>;
  readonly _tags: Tags = {} as Tags;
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

  interpolate(fn: InterpolateFn<Ref<T>>): RefField<T, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Ref<T>>, message?: string): RefField<T, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): RefField<T, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): RefField<T, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): RefField<T, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  predicted(): RefField<T, Tags & { predicted: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, predicted: true };
    return clone;
  }

  interpolated(): RefField<T, Tags & { interpolated: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, interpolated: true };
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
export function ref<S extends import("./schema").Schema<any, any>>(
  _target: S
): RefField<Infer<S>, EmptyTags> {
  return new RefField<Infer<S>, EmptyTags>();
}

// Re-export Infer for use in ref
import type { Infer } from "./types";
