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
}

export function boolean(): BooleanField<EmptyTags> {
  return new BooleanField();
}

// =============================================================================
// Id Field (typed string reference to an entity in a Map)
// =============================================================================

/**
 * A branded string type that indicates an ID referencing an entity of type T.
 * At runtime this is just a string (the entity's ID), but TypeScript
 * carries the type information for better tooling and documentation.
 * Use with Map-based entity storage.
 */
export type Id<T> = string & { readonly __idTarget?: T };

/**
 * IdField is a string field that carries type information about what
 * entity type it references. Serializes identically to StringField.
 */
class IdField<T, Tags extends FieldTags = EmptyTags>
  implements FieldType<Id<T>, Tags>
{
  readonly _type!: Id<T>;
  readonly _tags: Tags = {} as Tags;
  readonly _kind = "string" as const; // Same as string for interpolation
  readonly size = null; // Variable size
  readonly _idTarget!: T; // Phantom type for the referenced entity type
  _interpolate?: InterpolateFn<Id<T>>;
  _validate?: ValidateFn<Id<T>>;
  _validateMessage?: string;

  // Delegate to string encoding/decoding
  encode(
    value: Id<T>,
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
  ): { value: Id<T>; bytesRead: number } {
    const len = view.getUint32(offset, true);
    const strBytes = bytes.subarray(offset + 4, offset + 4 + len);
    return { value: textDecoder.decode(strBytes) as Id<T>, bytesRead: 4 + len };
  }

  calcSize(value: Id<T>): number {
    return 4 + textEncoder.encode(value).length;
  }

  validate(value: unknown): value is Id<T> {
    if (typeof value !== "string") {
      return false;
    }
    return this._validate ? this._validate(value as Id<T>) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is Id<T> {
    if (typeof value !== "string") {
      throw new ValidationError(path, "string (id)", value);
    }
    if (this._validate && !this._validate(value as Id<T>)) {
      const expected = this._validateMessage ?? "id passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Id<T>>): IdField<T, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Id<T>>, message?: string): IdField<T, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): IdField<T, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): IdField<T, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): IdField<T, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }
}

/**
 * Creates an ID field that references an entity of the given schema type.
 * At runtime this is just a string (the entity's ID), but TypeScript knows
 * what type of entity the string references. Use with Map-based entity storage.
 *
 * @example
 * ```ts
 * const playerSchema = schema({ x: number(), y: number() });
 * const projectileSchema = schema({
 *   ownerId: id(playerSchema),  // TypeScript knows this refs a Player
 *   x: number(),
 *   y: number(),
 * });
 *
 * // Usage:
 * const owner = state.players.get(projectile.ownerId);
 * // TypeScript: projectile.ownerId is Id<{ x: number, y: number }>
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function id<S extends import("./schema").Schema<any, any>>(
  _target: S
): IdField<Infer<S>, EmptyTags> {
  return new IdField<Infer<S>, EmptyTags>();
}

// =============================================================================
// Idx Field (typed numeric index to an entity in an Array)
// =============================================================================

/**
 * A branded number type that indicates an index referencing an entity of type T.
 * At runtime this is just a number (the array index), but TypeScript
 * carries the type information for better tooling and documentation.
 * Use with Array-based entity storage.
 */
export type Idx<T> = number & { readonly __idxTarget?: T };

/**
 * IdxField is a number field that carries type information about what
 * entity type it references. Serializes identically to NumberField (Float64).
 */
class IdxField<T, Tags extends FieldTags = EmptyTags>
  implements FieldType<Idx<T>, Tags>
{
  readonly _type!: Idx<T>;
  readonly _tags: Tags = {} as Tags;
  readonly _kind = "number" as const; // Same as number for interpolation
  readonly size = 8; // Float64
  readonly _idxTarget!: T; // Phantom type for the referenced entity type
  _interpolate?: InterpolateFn<Idx<T>>;
  _validate?: ValidateFn<Idx<T>>;
  _validateMessage?: string;

  encode(
    value: Idx<T>,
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
  ): { value: Idx<T>; bytesRead: number } {
    return { value: view.getFloat64(offset, true) as Idx<T>, bytesRead: 8 };
  }

  calcSize(_value: Idx<T>): number {
    return 8;
  }

  validate(value: unknown): value is Idx<T> {
    if (typeof value !== "number" || Number.isNaN(value)) {
      return false;
    }
    // Indices should be non-negative integers
    if (!Number.isInteger(value) || value < 0) {
      return this._validate ? this._validate(value as Idx<T>) : false;
    }
    return this._validate ? this._validate(value as Idx<T>) : true;
  }

  assertValid(value: unknown, path = ""): asserts value is Idx<T> {
    if (typeof value !== "number") {
      throw new ValidationError(path, "number (idx)", value);
    }
    if (Number.isNaN(value)) {
      throw new ValidationError(path, "number (idx, not NaN)", value);
    }
    if (!Number.isInteger(value) || value < 0) {
      throw new ValidationError(path, "non-negative integer (idx)", value);
    }
    if (this._validate && !this._validate(value as Idx<T>)) {
      const expected = this._validateMessage ?? "idx passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Idx<T>>): IdxField<T, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Idx<T>>, message?: string): IdxField<T, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): IdxField<T, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): IdxField<T, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): IdxField<T, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }
}

/**
 * Creates an index field that references an entity of the given schema type.
 * At runtime this is just a number (the array index), but TypeScript knows
 * what type of entity the index references. Use with Array-based entity storage.
 *
 * Note: Array indices can become stale if items are deleted or reordered.
 * Consider using `id()` with Map storage for more stable references.
 *
 * @example
 * ```ts
 * const playerSchema = schema({ x: number(), y: number() });
 * const projectileSchema = schema({
 *   ownerIdx: idx(playerSchema),  // TypeScript knows this refs a Player
 *   x: number(),
 *   y: number(),
 * });
 *
 * // Usage:
 * const owner = state.players[projectile.ownerIdx];
 * // TypeScript: projectile.ownerIdx is Idx<{ x: number, y: number }>
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function idx<S extends import("./schema").Schema<any, any>>(
  _target: S
): IdxField<Infer<S>, EmptyTags> {
  return new IdxField<Infer<S>, EmptyTags>();
}

// Re-export Infer for use in id/idx
import type { Infer } from "./types";

// =============================================================================
// OwnerId Field (marks ownership for prediction)
// =============================================================================

/**
 * OwnerIdField is a string field that marks ownership of an object.
 * When an object has an `ownerId()` field, the runtime uses its value
 * to determine which player "owns" the object for prediction purposes.
 * 
 * Ownership implies prediction: the owning player's client predicts this
 * object's state, while other players interpolate toward server state.
 * 
 * Serializes identically to StringField.
 */
class OwnerIdField<Tags extends FieldTags = EmptyTags>
  implements FieldType<string, Tags>
{
  readonly _type!: string;
  readonly _tags: Tags;
  readonly _kind = "string" as const;
  readonly size = null; // Variable size
  _interpolate?: InterpolateFn<string>;
  _validate?: ValidateFn<string>;
  _validateMessage?: string;

  constructor() {
    // Always include isOwnerId tag
    this._tags = { isOwnerId: true } as Tags;
  }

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
      throw new ValidationError(path, "string (ownerId)", value);
    }
    if (this._validate && !this._validate(value)) {
      const expected = this._validateMessage ?? "ownerId passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<string>): OwnerIdField<Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<string>, message?: string): OwnerIdField<Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods (isOwnerId is always set)
  clientAuth(): OwnerIdField<Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): OwnerIdField<Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): OwnerIdField<Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }
}

/**
 * Creates an ownerId field that marks object ownership for prediction.
 * The value of this field determines which player "owns" the containing object.
 * 
 * Ownership implies prediction: the runtime will automatically:
 * - Predict this object's state for the owning player
 * - Interpolate this object's state for other players
 * 
 * @example
 * ```ts
 * const projectileSchema = schema({
 *   ownerId: ownerId(),  // This projectile is owned by this player
 *   x: number().interpolate(lerp),
 *   y: number().interpolate(lerp),
 * });
 * 
 * // In a map:
 * const gameSchema = schema({
 *   projectiles: map(projectileSchema),
 * });
 * 
 * // Runtime can query: "Is projectile X owned by player Y?"
 * // If yes → predict; if no → interpolate
 * ```
 */
export function ownerId(): OwnerIdField<{ isOwnerId: true }> {
  return new OwnerIdField<{ isOwnerId: true }>();
}
