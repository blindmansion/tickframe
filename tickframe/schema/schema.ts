import {
  type FieldType,
  type InterpolateFn,
  type ValidateFn,
  ValidationError,
} from "./types";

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
