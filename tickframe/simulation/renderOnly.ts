import type { FieldType, Schema } from "../schema";
import type { ArrayField, MapField } from "../schema/containers";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

type AnyFieldType = FieldType<unknown>;

function isRenderOnly(field: AnyFieldType): boolean {
  return (field as unknown as { _tags?: { renderOnly?: true } })._tags?.renderOnly === true;
}

/**
 * Copy only `renderOnly` fields from `source` into `target`, mutating `target` in place.
 *
 * - `renderOnly` fields are treated as opaque and copied by reference/value (no cloning).
 * - Non-`renderOnly` fields are traversed to find nested `renderOnly` fields.
 */
export function copyRenderOnlyFields<S extends AnySchema>(
  schema: S,
  target: S["_type"],
  source: S["_type"]
): void {
  copyRenderOnlyValue(schema, target, source);
}

function copyRenderOnlyValue(field: AnyFieldType, target: unknown, source: unknown): void {
  if (source == null || target == null) {
    return;
  }

  // If the field itself is renderOnly, the parent should handle assignment.
  // (We don't have parent access here.)
  if (isRenderOnly(field)) {
    return;
  }

  switch (field._kind) {
    case "object": {
      const schema = field as AnySchema;
      const t = target as Record<string, unknown>;
      const s = source as Record<string, unknown>;

      for (const key of schema.getFieldKeys()) {
        const child = schema.getField(key);
        if (!child) continue;

        if (isRenderOnly(child)) {
          // Copy by assignment (no cloning) to preserve continuity and references.
          t[key] = s[key];
          continue;
        }

        copyRenderOnlyValue(child, t[key], s[key]);
      }
      return;
    }
    case "map": {
      const mapField = field as MapField<unknown, FieldType<unknown>>;
      const valueSchema = mapField._value;
      const t = target as Map<string, unknown>;
      const s = source as Map<string, unknown>;

      // Only recurse where both sides have entries; renderOnly values are copied by parent.
      for (const [key, sourceValue] of s) {
        const targetValue = t.get(key);
        if (targetValue === undefined) continue;

        if (isRenderOnly(valueSchema)) {
          t.set(key, sourceValue);
        } else {
          copyRenderOnlyValue(valueSchema, targetValue, sourceValue);
        }
      }
      return;
    }
    case "array": {
      const arrayField = field as ArrayField<unknown, FieldType<unknown>>;
      const itemSchema = arrayField._item;
      const t = target as unknown[];
      const s = source as unknown[];

      const len = Math.min(t.length, s.length);
      for (let i = 0; i < len; i++) {
        if (isRenderOnly(itemSchema)) {
          t[i] = s[i];
        } else {
          copyRenderOnlyValue(itemSchema, t[i], s[i]);
        }
      }
      return;
    }
    default:
      return;
  }
}

/**
 * Overwrite `target` with `source` for all fields EXCEPT `renderOnly`, mutating `target` in place
 * when possible, and returning the updated value for assignment by the caller.
 *
 * This is useful for applying authoritative server state while preserving client-only render state.
 */
export function overwritePreservingRenderOnly(
  field: AnyFieldType,
  target: unknown,
  source: unknown
): unknown {
  // Preserve render-only entirely.
  if (isRenderOnly(field)) {
    return target;
  }

  // Source null/undefined should win for non-renderOnly fields.
  if (source == null) {
    return source;
  }

  switch (field._kind) {
    case "object": {
      const schema = field as AnySchema;
      const t = target as Record<string, unknown> | undefined;
      const s = source as Record<string, unknown>;

      // If there's no mutable target object, replace wholesale.
      if (t == null || typeof t !== "object") {
        return structuredClone(s);
      }

      for (const key of schema.getFieldKeys()) {
        const child = schema.getField(key);
        if (!child) continue;

        if (isRenderOnly(child)) {
          // Keep target render state
          continue;
        }

        const nextTarget = t[key];
        const nextSource = s[key];

        const updated = overwritePreservingRenderOnly(child, nextTarget, nextSource);
        t[key] = updated;
      }

      return t;
    }
    case "map": {
      const mapField = field as MapField<unknown, FieldType<unknown>>;
      const valueSchema = mapField._value;
      const t = target as Map<string, unknown> | undefined;
      const s = source as Map<string, unknown>;

      if (!(t instanceof Map)) {
        return structuredClone(s);
      }

      // Update / add entries
      for (const [key, sourceValue] of s) {
        const targetValue = t.get(key);
        if (targetValue === undefined) {
          t.set(key, structuredClone(sourceValue));
        } else {
          const updated = overwritePreservingRenderOnly(valueSchema, targetValue, sourceValue);
          t.set(key, updated);
        }
      }

      // Remove entries missing in source
      for (const key of t.keys()) {
        if (!s.has(key)) {
          t.delete(key);
        }
      }

      return t;
    }
    case "array": {
      const arrayField = field as ArrayField<unknown, FieldType<unknown>>;
      const itemSchema = arrayField._item;
      const t = target as unknown[] | undefined;
      const s = source as unknown[];

      if (!Array.isArray(t)) {
        return structuredClone(s);
      }

      t.length = s.length;
      for (let i = 0; i < s.length; i++) {
        const sourceItem = s[i];
        const targetItem = t[i];
        if (targetItem === undefined) {
          t[i] = structuredClone(sourceItem);
        } else {
          t[i] = overwritePreservingRenderOnly(itemSchema, targetItem, sourceItem);
        }
      }

      return t;
    }
    default:
      // Primitive: overwrite
      return source;
  }
}

type RenderOnlyInitMap = Record<string, (owner: unknown) => unknown>;

/**
 * Ensure all `renderOnly` fields that have initializers are initialized (if currently undefined).
 *
 * This is intended to support scenarios where `renderOnly` fields are omitted
 * from authoritative state (e.g. network snapshots), but we still want render
 * code to see stable initial values.
 *
 * Notes:
 * - Initialization is **lazy**: only fills `undefined` values.
 * - The owner passed to init callbacks is the owning object for that schema node
 *   (typed readonly at compile time via `Schema.initRenderOnly`).
 */
export function ensureRenderOnlyInitialized<S extends AnySchema>(
  schema: S,
  state: S["_type"]
): void {
  ensureRenderOnlyValue(schema, state);
}

function ensureRenderOnlyValue(field: AnyFieldType, value: unknown): void {
  if (value == null) return;

  if (isRenderOnly(field)) {
    // renderOnly field itself is initialized by the parent schema's initializer map.
    return;
  }

  switch (field._kind) {
    case "object": {
      const schema = field as AnySchema;
      const obj = value as Record<string, unknown>;
      const initMap = (schema as unknown as { _renderOnlyInit?: RenderOnlyInitMap })
        ._renderOnlyInit;

      for (const key of schema.getFieldKeys()) {
        const child = schema.getField(key);
        if (!child) continue;

        if (isRenderOnly(child)) {
          if (obj[key] === undefined && initMap?.[key]) {
            obj[key] = initMap[key](obj);
          }
          continue; // do not recurse into renderOnly content
        }

        ensureRenderOnlyValue(child, obj[key]);
      }
      return;
    }
    case "map": {
      const mapField = field as MapField<unknown, FieldType<unknown>>;
      const valueSchema = mapField._value;
      const m = value as Map<string, unknown>;

      for (const entry of m.values()) {
        ensureRenderOnlyValue(valueSchema, entry);
      }
      return;
    }
    case "array": {
      const arrayField = field as ArrayField<unknown, FieldType<unknown>>;
      const itemSchema = arrayField._item;
      const arr = value as unknown[];
      for (const item of arr) {
        ensureRenderOnlyValue(itemSchema, item);
      }
      return;
    }
    default:
      return;
  }
}

