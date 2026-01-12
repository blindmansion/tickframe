import {
  type AnyField,
  type EmptyTags,
  type FieldTags,
  type FieldType,
  type InterpolateFn,
  type ValidateFn,
  ValidationError,
} from "./types";

// =============================================================================
// State Schema (Object) Field
// =============================================================================

type SchemaFields = Record<string, AnyField>;

type InferFields<S extends SchemaFields> = {
  [K in keyof S]: S[K]["_type"];
};

// Prettify for better hover display
type Prettify<T> = { [K in keyof T]: T[K] } & {};

// Keys in a schema whose fields are tagged renderOnly
type RenderOnlyKeys<S extends SchemaFields> = {
  [K in keyof S]: S[K]["_tags"] extends { renderOnly: true } ? K : never;
}[keyof S];

type RenderOnlyInitializers<S extends SchemaFields> = Partial<{
  [K in RenderOnlyKeys<S>]: (owner: Readonly<Prettify<InferFields<S>>>) => S[K]["_type"];
}>;

export class Schema<S extends SchemaFields, Tags extends FieldTags = EmptyTags>
  implements FieldType<Prettify<InferFields<S>>, Tags>
{
  readonly _type!: Prettify<InferFields<S>>;
  readonly _tags: Tags = {} as Tags;
  readonly _kind = "object" as const;
  readonly size: number | null;
  readonly _fields: S;
  readonly _predictField?: string; // Field name that holds owner ID for prediction
  readonly _interpolate?: InterpolateFn<Prettify<InferFields<S>>>;
  readonly _validate?: ValidateFn<Prettify<InferFields<S>>>;
  readonly _validateMessage?: string;
  readonly _renderOnlyInit?: RenderOnlyInitializers<S>;
  private readonly fieldEntries: [string, AnyField][];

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
      // renderOnly fields are client-local and should not be serialized.
      if (field._tags.renderOnly === true) {
        continue;
      }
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
      // renderOnly fields are not serialized; initialize to undefined and let
      // client runtime fill via Schema.initRenderOnly (lazy init).
      if (field._tags.renderOnly === true) {
        result[key] = undefined;
        continue;
      }
      const decoded = field.decode(view, bytes, offset + bytesRead);
      result[key] = decoded.value;
      bytesRead += decoded.bytesRead;
    }
    return { value: result as Prettify<InferFields<S>>, bytesRead };
  }

  calcSize(value: Prettify<InferFields<S>>): number {
    let size = 0;
    for (const [key, field] of this.fieldEntries) {
      // renderOnly fields are client-local and should not be serialized.
      if (field._tags.renderOnly === true) {
        continue;
      }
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
      if (field._tags.renderOnly === true) {
        // renderOnly fields may be omitted/undefined in authoritative state.
        // If present, validate; otherwise accept.
        if (key in obj && obj[key] !== undefined && !field.validate(obj[key])) {
          return false;
        }
        continue;
      }

      if (!(key in obj)) return false;
      if (!field.validate(obj[key])) return false;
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
      if (field._tags.renderOnly === true) {
        // renderOnly fields may be omitted/undefined in authoritative state.
        // If present, validate; otherwise accept.
        if (key in obj && obj[key] !== undefined) {
          const f: FieldType<unknown> = field;
          f.assertValid(obj[key], fieldPath);
        }
        continue;
      }

      if (!(key in obj)) throw new ValidationError(fieldPath, field._kind, undefined);
      const f: FieldType<unknown> = field;
      f.assertValid(obj[key], fieldPath);
    }

    // Run custom validator if present
    if (this._validate && !this._validate(value as Prettify<InferFields<S>>)) {
      const expected = this._validateMessage ?? "object passing check()";
      throw new ValidationError(path, expected, value);
    }
  }

  interpolate(fn: InterpolateFn<Prettify<InferFields<S>>>): Schema<S, Tags> {
    const clone = Object.create(this);
    clone._interpolate = fn;
    return clone;
  }

  check(fn: ValidateFn<Prettify<InferFields<S>>>, message?: string): Schema<S, Tags> {
    const clone = Object.create(this);
    clone._validate = fn;
    clone._validateMessage = message;
    return clone;
  }

  // Tag builder methods
  clientAuth(): Schema<S, Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }

  secret(): Schema<S, Tags & { secret: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, secret: true };
    return clone;
  }

  renderOnly(): Schema<S, Tags & { renderOnly: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, renderOnly: true };
    return clone;
  }

  /**
   * Register initializers for `renderOnly` fields on this schema.
   *
   * These callbacks are intended for client-side render state that is not part
   * of simulation/resimulation and may be omitted from network state.
   *
   * The callback receives a **readonly** view of the owning object (this schema's value).
   */
  initRenderOnly(inits: RenderOnlyInitializers<S>): Schema<S, Tags> {
    const clone = Object.create(this);
    clone._renderOnlyInit = {
      ...(this._renderOnlyInit ?? {}),
      ...(inits ?? {}),
    };
    return clone;
  }

  /**
   * Mark this schema as owned/predicted by the value of a field.
   * The specified field should contain a player ID string.
   * 
   * Ownership implies prediction: the owning player's client predicts
   * objects of this schema type, while other players interpolate toward server state.
   * Ownership cascades to all nested/embedded data.
   * 
   * @param field - The name of the field that holds the owner's player ID
   * 
   * @example
   * ```ts
   * const projectileSchema = schema({
   *   ownerId: string(),  // Owner player ID
   *   x: number().interpolate(lerp),
   *   y: number().interpolate(lerp),
   *   vx: number(),
   *   vy: number(),
   * }).predict('ownerId');
   * 
   * // Runtime knows: projectile.ownerId determines who predicts this object
   * ```
   */
  predict(field: string): Schema<S, Tags> {
    const clone = Object.create(this);
    clone._predictField = field;
    return clone;
  }

  /** Get a field schema by key (for interpolation walking) */
  getField(key: string): AnyField | undefined {
    return this._fields[key];
  }

  /** Get all field keys (sorted) */
  getFieldKeys(): string[] {
    return this.fieldEntries.map(([k]) => k);
  }

  /** Get field tags by key (for runtime queries) */
  getFieldTags(key: string): FieldTags {
    return this._fields[key]?._tags ?? {};
  }

  /** Get all field keys that have a specific tag */
  getFieldsByTag(tag: keyof FieldTags): string[] {
    return this.fieldEntries
      .filter(([, field]) => field._tags[tag] === true)
      .map(([key]) => key);
  }
}

export function schema<S extends SchemaFields>(fields: S): Schema<S, EmptyTags> {
  return new Schema(fields);
}

// =============================================================================
// View Type Helpers
// =============================================================================

/** Any schema type - used for permissive constraints */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// Import container types for recursive view processing
// We use import() to avoid circular dependencies at runtime
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyArrayField = import("./containers").ArrayField<any, any, any>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMapField = import("./containers").MapField<any, any, any>;

/**
 * Helper to check if a field has a specific tag.
 * Returns true if the tag is present, false otherwise.
 */
type FieldHasTag<F extends AnyField, Tag extends keyof FieldTags> =
  F["_tags"] extends { [K in Tag]: true } ? true : false;

/** Primitive types that should not be recursively transformed */
type Primitive = string | number | boolean | symbol | bigint | null | undefined;

/**
 * Deep readonly type that recursively makes all properties readonly,
 * including Map and Array contents. Used for primitive/non-schema values.
 * Branded types (like Id<T>) are preserved as-is since they extend primitives.
 */
type DeepReadonly<T> = T extends Primitive
  ? T
  : T extends Map<infer K, infer V>
    ? ReadonlyMap<K, DeepReadonly<V>>
    : T extends ReadonlyMap<infer K, infer V>
      ? ReadonlyMap<K, DeepReadonly<V>>
      : T extends Array<infer U>
        ? ReadonlyArray<DeepReadonly<U>>
        : T extends ReadonlyArray<infer U>
          ? ReadonlyArray<DeepReadonly<U>>
          : T extends object
            ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
            : T;

/**
 * Deep mutable type that recursively makes all properties mutable.
 * Used for primitive/non-schema values.
 * Branded types (like Id<T>) are preserved as-is since they extend primitives.
 */
type DeepMutable<T> = T extends Primitive
  ? T
  : T extends ReadonlyMap<infer K, infer V>
    ? Map<K, DeepMutable<V>>
    : T extends Map<infer K, infer V>
      ? Map<K, DeepMutable<V>>
      : T extends ReadonlyArray<infer U>
        ? Array<DeepMutable<U>>
        : T extends Array<infer U>
          ? Array<DeepMutable<U>>
          : T extends object
            ? { -readonly [K in keyof T]: DeepMutable<T[K]> }
            : T;

// =============================================================================
// Recursive View Value Transformers
// =============================================================================

/**
 * Recursively apply TickView transformation to a field's value.
 * - If field is a Schema: apply TickView recursively
 * - If field is a MapField with Schema value: Map<string, TickView<ValueSchema>>
 * - If field is an ArrayField with Schema item: Array<TickView<ItemSchema>>
 * - Otherwise: use DeepMutable (for mutable) or DeepReadonly (for readonly)
 */
type TickViewMutableValue<F extends AnyField> =
  // Is this a Schema? Apply TickView recursively
  F extends AnySchema ? TickView<F> :
  // Is this a MapField? Check if value is a Schema
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? Map<string, TickView<F["_value"]>>
      : DeepMutable<F["_type"]>
  ) :
  // Is this an ArrayField? Check if item is a Schema
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? Array<TickView<F["_item"]>>
      : DeepMutable<F["_type"]>
  ) :
  // Primitive type
  DeepMutable<F["_type"]>;

type TickViewReadonlyValue<F extends AnyField> =
  F extends AnySchema ? Readonly<TickView<F>> :
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? ReadonlyMap<string, TickView<F["_value"]>>
      : DeepReadonly<F["_type"]>
  ) :
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? ReadonlyArray<TickView<F["_item"]>>
      : DeepReadonly<F["_type"]>
  ) :
  DeepReadonly<F["_type"]>;

/**
 * Recursively apply ApplyInputView transformation to a field's value.
 */
type ApplyInputViewMutableValue<F extends AnyField> =
  F extends AnySchema ? ApplyInputView<F> :
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? Map<string, ApplyInputView<F["_value"]>>
      : DeepMutable<F["_type"]>
  ) :
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? Array<ApplyInputView<F["_item"]>>
      : DeepMutable<F["_type"]>
  ) :
  DeepMutable<F["_type"]>;

type ApplyInputViewReadonlyValue<F extends AnyField> =
  F extends AnySchema ? Readonly<ApplyInputView<F>> :
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? ReadonlyMap<string, ApplyInputView<F["_value"]>>
      : DeepReadonly<F["_type"]>
  ) :
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? ReadonlyArray<ApplyInputView<F["_item"]>>
      : DeepReadonly<F["_type"]>
  ) :
  DeepReadonly<F["_type"]>;

/**
 * Recursively apply RenderView transformation to a field's value.
 */
type RenderViewMutableValue<F extends AnyField> =
  F extends AnySchema ? RenderView<F> :
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? Map<string, RenderView<F["_value"]>>
      : DeepMutable<F["_type"]>
  ) :
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? Array<RenderView<F["_item"]>>
      : DeepMutable<F["_type"]>
  ) :
  DeepMutable<F["_type"]>;

type RenderViewReadonlyValue<F extends AnyField> =
  F extends AnySchema ? Readonly<RenderView<F>> :
  F extends AnyMapField ? (
    F["_value"] extends AnySchema 
      ? ReadonlyMap<string, RenderView<F["_value"]>>
      : DeepReadonly<F["_type"]>
  ) :
  F extends AnyArrayField ? (
    F["_item"] extends AnySchema
      ? ReadonlyArray<RenderView<F["_item"]>>
      : DeepReadonly<F["_type"]>
  ) :
  DeepReadonly<F["_type"]>;

// =============================================================================
// TickView - Server simulation view
// =============================================================================

// Helper: Filter field keys for TickView (exclude secret and renderOnly)
type TickViewKeys<S extends AnySchema> = {
  [K in keyof S["_fields"]]:
    FieldHasTag<S["_fields"][K], "secret"> extends true ? never :
    FieldHasTag<S["_fields"][K], "renderOnly"> extends true ? never :
    K
}[keyof S["_fields"]];

// Helper: Keys of mutable fields in TickView (not clientAuth)
type TickViewMutableKeys<S extends AnySchema> = {
  [K in TickViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "clientAuth"> extends true ? never : K
}[TickViewKeys<S>];

// Helper: Keys of readonly fields in TickView (clientAuth)
type TickViewReadonlyKeys<S extends AnySchema> = {
  [K in TickViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "clientAuth"> extends true ? K : never
}[TickViewKeys<S>];

/**
 * TickView: The view of state used in the server's tick function.
 *
 * - Excludes: `secret` and `renderOnly` fields (not visible)
 * - Mutable: All fields EXCEPT `clientAuth` fields
 * - Readonly: `clientAuth` fields (client is authoritative, server cannot modify)
 * - Recursive: Nested schemas in containers also get TickView applied
 *
 * @example
 * ```ts
 * const playerSchema = schema({
 *   x: number().interpolate(lerp),
 *   health: number(),
 *   lookAngle: number().clientAuth(),  // readonly in tick
 *   animFrame: number().renderOnly(),  // excluded
 * });
 * type PlayerTick = TickView<typeof playerSchema>;
 * // { x: number; health: number; readonly lookAngle: number }
 * ```
 */
export type TickView<S extends AnySchema> = Prettify<
  // Mutable fields (recursively apply TickView to nested schemas)
  { -readonly [K in TickViewMutableKeys<S>]: TickViewMutableValue<S["_fields"][K]> } &
  // Readonly fields (clientAuth) - recursively apply TickView to nested schemas
  { readonly [K in TickViewReadonlyKeys<S>]: TickViewReadonlyValue<S["_fields"][K]> }
>;

// =============================================================================
// ApplyInputView - Client prediction view
// =============================================================================

// Helper: Filter field keys for ApplyInputView (same as TickView - exclude secret and renderOnly)
type ApplyInputViewKeys<S extends AnySchema> = TickViewKeys<S>;

// Helper: Keys of mutable fields in ApplyInputView (clientAuth - opposite of TickView)
type ApplyInputViewMutableKeys<S extends AnySchema> = {
  [K in ApplyInputViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "clientAuth"> extends true ? K : never
}[ApplyInputViewKeys<S>];

// Helper: Keys of readonly fields in ApplyInputView (not clientAuth)
type ApplyInputViewReadonlyKeys<S extends AnySchema> = {
  [K in ApplyInputViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "clientAuth"> extends true ? never : K
}[ApplyInputViewKeys<S>];

/**
 * ApplyInputView: The view of state used when applying player inputs (client prediction).
 *
 * - Excludes: `secret` and `renderOnly` fields (not visible)
 * - Readonly: All fields by default
 * - Mutable: Only `clientAuth` fields (client owns these)
 * - Recursive: Nested schemas in containers also get ApplyInputView applied
 *
 * @example
 * ```ts
 * const playerSchema = schema({
 *   x: number().interpolate(lerp),      // readonly
 *   health: number(),                   // readonly
 *   lookAngle: number().clientAuth(),   // mutable
 * });
 * type PlayerInput = ApplyInputView<typeof playerSchema>;
 * // { readonly x: number; readonly health: number; lookAngle: number }
 * ```
 */
export type ApplyInputView<S extends AnySchema> = Prettify<
  // Mutable fields (clientAuth) - recursively apply ApplyInputView to nested schemas
  { -readonly [K in ApplyInputViewMutableKeys<S>]: ApplyInputViewMutableValue<S["_fields"][K]> } &
  // Readonly fields (not clientAuth) - recursively apply ApplyInputView to nested schemas
  { readonly [K in ApplyInputViewReadonlyKeys<S>]: ApplyInputViewReadonlyValue<S["_fields"][K]> }
>;

// =============================================================================
// RenderView - Rendering view
// =============================================================================

// Helper: Filter field keys for RenderView (exclude only secret)
type RenderViewKeys<S extends AnySchema> = {
  [K in keyof S["_fields"]]:
    FieldHasTag<S["_fields"][K], "secret"> extends true ? never : K
}[keyof S["_fields"]];

// Helper: Keys of mutable fields in RenderView (renderOnly)
type RenderViewMutableKeys<S extends AnySchema> = {
  [K in RenderViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "renderOnly"> extends true ? K : never
}[RenderViewKeys<S>];

// Helper: Keys of readonly fields in RenderView (not renderOnly)
type RenderViewReadonlyKeys<S extends AnySchema> = {
  [K in RenderViewKeys<S>]:
    FieldHasTag<S["_fields"][K], "renderOnly"> extends true ? never : K
}[RenderViewKeys<S>];

/**
 * RenderView: The view of state used in the render function.
 *
 * - Excludes: `secret` fields (never visible to client)
 * - Readonly: All fields by default
 * - Mutable: Only `renderOnly` fields (render-specific state)
 * - Recursive: Nested schemas in containers also get RenderView applied
 *
 * @example
 * ```ts
 * const playerSchema = schema({
 *   x: number().interpolate(lerp),      // readonly
 *   health: number(),                   // readonly
 *   animFrame: number().renderOnly(),   // mutable
 * });
 * type PlayerRender = RenderView<typeof playerSchema>;
 * // { readonly x: number; readonly health: number; animFrame: number }
 * ```
 */
export type RenderView<S extends AnySchema> = Prettify<
  // Mutable fields (renderOnly) - recursively apply RenderView to nested schemas
  { -readonly [K in RenderViewMutableKeys<S>]: RenderViewMutableValue<S["_fields"][K]> } &
  // Readonly fields (not renderOnly) - recursively apply RenderView to nested schemas
  { readonly [K in RenderViewReadonlyKeys<S>]: RenderViewReadonlyValue<S["_fields"][K]> }
>;
