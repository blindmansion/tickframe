import type { FieldType, Schema } from "../schema";
import type { MapField, ArrayField } from "../schema/containers";
import { overwritePreservingRenderOnly } from "./renderOnly";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Schema Walking Types
// =============================================================================

/**
 * Context for reconciliation - provides the local player ID.
 */
export interface ReconcileContext {
  /** The local player's ID - used to determine ownership */
  playerId: string;
}

/**
 * Options for the reconcile function.
 */
export interface ReconcileOptions<S extends AnySchema> {
  /** The schema describing the state structure */
  schema: S;
  /** The authoritative server state (for a past tick) */
  serverState: S["_type"];
  /** Context with local player ID */
  context: ReconcileContext;
}

/**
 * Result of reconciliation.
 */
export interface ReconcileResult<S extends AnySchema> {
  /**
   * The reconciled state - server state used as the base for resimulation.
   * Ownership context is tracked so that resimulation knows which objects
   * to run prediction on.
   */
  state: S["_type"];
}

// =============================================================================
// Reconciliation
// =============================================================================

/**
 * Reconcile server state with local state based on schema ownership.
 *
 * This walks the schema tree and produces server state as the base for
 * resimulation. Ownership tracking is done at the container level (via
 * `.predict()` tags) to determine which objects will be resimulated.
 *
 * After resimulation, the client's predicted state (including clientAuth
 * fields set by inputs) will be correct because applyInput sets them.
 *
 * @param options - Reconciliation options
 * @returns The reconciled state (server state as base)
 */
export function reconcile<S extends AnySchema>(
  options: ReconcileOptions<S>
): ReconcileResult<S> {
  const { schema, serverState, context } = options;

  // Walk the schema and produce server state as base for resimulation
  const state = reconcileValue(schema, serverState, context.playerId) as S["_type"];

  return { state };
}

/**
 * Recursively reconcile a value based on its field type.
 * Uses server state as the base - resimulation will restore local values.
 *
 * @param field - The field schema
 * @param serverValue - The server's value
 * @param playerId - The local player's ID
 * @returns The reconciled value (server state)
 */
function reconcileValue(
  field: FieldType<unknown>,
  serverValue: unknown,
  playerId: string
): unknown {
  // Handle null/undefined
  if (serverValue == null) {
    return serverValue;
  }

  switch (field._kind) {
    case "object":
      return reconcileObject(
        field as AnySchema,
        serverValue as Record<string, unknown>,
        playerId
      );

    case "map":
      return reconcileMap(
        field as MapField<unknown, FieldType<unknown>>,
        serverValue as Map<string, unknown>,
        playerId
      );

    case "array":
      return reconcileArray(
        field as ArrayField<unknown, FieldType<unknown>>,
        serverValue as unknown[],
        playerId
      );

    default:
      // Primitive types - use server value
      return serverValue;
  }
}

/**
 * Reconcile an object (schema) value.
 * Deep clones server state as the base for resimulation.
 */
function reconcileObject(
  schema: AnySchema,
  serverObj: Record<string, unknown>,
  playerId: string
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  // Walk each field and reconcile recursively
  for (const key of schema.getFieldKeys()) {
    const fieldSchema = schema.getField(key);
    if (!fieldSchema) continue;

    result[key] = reconcileValue(fieldSchema, serverObj[key], playerId);
  }

  return result;
}

/**
 * Reconcile a map value.
 * Deep clones server state as the base for resimulation.
 */
function reconcileMap(
  mapField: MapField<unknown, FieldType<unknown>>,
  serverMap: Map<string, unknown>,
  playerId: string
): Map<string, unknown> {
  const result = new Map<string, unknown>();
  const valueSchema = mapField._value;

  for (const [key, serverValue] of serverMap) {
    result.set(key, reconcileValue(valueSchema, serverValue, playerId));
  }

  return result;
}

/**
 * Reconcile an array value.
 * Deep clones server state as the base for resimulation.
 */
function reconcileArray(
  arrayField: ArrayField<unknown, FieldType<unknown>>,
  serverArr: unknown[],
  playerId: string
): unknown[] {
  const result: unknown[] = [];
  const itemSchema = arrayField._item;

  for (const serverItem of serverArr) {
    result.push(reconcileValue(itemSchema, serverItem, playerId));
  }

  return result;
}

// =============================================================================
// Restore Non-Owned State
// =============================================================================

/**
 * Options for restoreNonOwned function.
 */
export interface RestoreNonOwnedOptions<S extends AnySchema> {
  /** The schema describing the state structure */
  schema: S;
  /** The target state to modify (predicted state) */
  target: S["_type"];
  /** The source state to copy from (server state) */
  source: S["_type"];
  /** The local player's ID - used to determine ownership */
  playerId: string;
}

/**
 * Restore non-owned objects in the target state from the source state.
 *
 * After running tick/resimulation, non-owned objects may have drifted
 * (since we don't have their inputs). This function walks the schema
 * and copies non-owned values from source (server state) to target.
 *
 * Owned objects (determined by `.predict()` tags) are left unchanged.
 *
 * This mutates the target state in place.
 *
 * @param options - Options containing schema, target, source, and playerId
 */
export function restoreNonOwned<S extends AnySchema>(
  options: RestoreNonOwnedOptions<S>
): void {
  const { schema, target, source, playerId } = options;
  restoreNonOwnedValue(schema, target, source, playerId, false);
}

/**
 * Recursively restore non-owned values.
 *
 * @param field - The field schema
 * @param target - The target value (will be mutated)
 * @param source - The source value (server state)
 * @param playerId - The local player's ID
 * @param isOwned - Whether we're currently inside an owned context
 * @returns Whether the entire value should be replaced (for primitives)
 */
function restoreNonOwnedValue(
  field: FieldType<unknown>,
  target: unknown,
  source: unknown,
  playerId: string,
  isOwned: boolean
): boolean {
  // renderOnly fields are client-local and must never be restored from server state.
  if ((field as unknown as { _tags?: { renderOnly?: true } })._tags?.renderOnly) {
    return false;
  }

  // Handle null/undefined - always use source
  if (source == null) {
    return !isOwned;
  }

  switch (field._kind) {
    case "object":
      restoreNonOwnedObject(
        field as AnySchema,
        target as Record<string, unknown>,
        source as Record<string, unknown>,
        playerId,
        isOwned
      );
      return false; // Objects are mutated in place

    case "map":
      restoreNonOwnedMap(
        field as MapField<unknown, FieldType<unknown>>,
        target as Map<string, unknown>,
        source as Map<string, unknown>,
        playerId
      );
      return false; // Maps are mutated in place

    case "array":
      restoreNonOwnedArray(
        field as ArrayField<unknown, FieldType<unknown>>,
        target as unknown[],
        source as unknown[],
        playerId
      );
      return false; // Arrays are mutated in place

    default:
      // Primitive types - signal whether to replace
      return !isOwned;
  }
}

/**
 * Restore non-owned values in an object.
 */
function restoreNonOwnedObject(
  schema: AnySchema,
  target: Record<string, unknown>,
  source: Record<string, unknown>,
  playerId: string,
  isOwned: boolean
): void {
  // Check if this schema has a predict field that determines ownership
  const predictField = schema._predictField;
  let objectIsOwned = isOwned;

  if (predictField !== undefined && source[predictField] === playerId) {
    objectIsOwned = true;
  }

  // Walk each field
  for (const key of schema.getFieldKeys()) {
    const fieldSchema = schema.getField(key);
    if (!fieldSchema) continue;

    const shouldReplace = restoreNonOwnedValue(
      fieldSchema,
      target[key],
      source[key],
      playerId,
      objectIsOwned
    );

    // For primitives in non-owned context, copy from source
    if (shouldReplace) {
      target[key] = source[key];
    }
  }
}

/**
 * Restore non-owned values in a map.
 * Maps with .predict() use keys as owner IDs.
 */
function restoreNonOwnedMap(
  mapField: MapField<unknown, FieldType<unknown>>,
  target: Map<string, unknown>,
  source: Map<string, unknown>,
  playerId: string
): void {
  const valueSchema = mapField._value;
  const keysAreOwners = mapField._predictKeys === true;
  const predictField = mapField._predictField;

  // Handle entries that exist in source
  for (const [key, sourceValue] of source) {
    // Determine if this entry is owned by the local player
    let entryIsOwned = false;
    if (keysAreOwners) {
      entryIsOwned = key === playerId;
    } else if (predictField !== undefined) {
      const ownerValue = (sourceValue as Record<string, unknown>)?.[predictField];
      entryIsOwned = ownerValue === playerId;
    }

    if (!entryIsOwned) {
      // Non-owned: overwrite from server, but preserve any client-local renderOnly fields
      const existing = target.get(key);
      if (existing === undefined) {
        target.set(key, structuredClone(sourceValue));
      } else {
        target.set(key, overwritePreservingRenderOnly(valueSchema, existing, sourceValue));
      }
    } else {
      // Owned: recurse into value to handle nested non-owned fields
      const targetValue = target.get(key);
      if (targetValue !== undefined) {
        restoreNonOwnedValue(valueSchema, targetValue, sourceValue, playerId, true);
      }
    }
  }

  // Remove entries that don't exist in source
  for (const key of target.keys()) {
    if (!source.has(key)) {
      target.delete(key);
    }
  }
}

/**
 * Restore non-owned values in an array.
 */
function restoreNonOwnedArray(
  arrayField: ArrayField<unknown, FieldType<unknown>>,
  target: unknown[],
  source: unknown[],
  playerId: string
): void {
  const itemSchema = arrayField._item;
  const predictField = arrayField._predictField;

  // Resize array to match source
  target.length = source.length;

  for (let i = 0; i < source.length; i++) {
    const sourceItem = source[i];

    // Determine if this item is owned by the local player
    let itemIsOwned = false;
    if (predictField !== undefined) {
      const ownerValue = (sourceItem as Record<string, unknown>)?.[predictField];
      itemIsOwned = ownerValue === playerId;
    }

    if (!itemIsOwned) {
      // Non-owned: overwrite from server, but preserve any client-local renderOnly fields
      const existing = target[i];
      if (existing === undefined) {
        target[i] = structuredClone(sourceItem);
      } else {
        target[i] = overwritePreservingRenderOnly(itemSchema, existing, sourceItem);
      }
    } else {
      // Owned: recurse into item to handle nested non-owned fields
      if (target[i] !== undefined) {
        restoreNonOwnedValue(itemSchema, target[i], sourceItem, playerId, true);
      } else {
        target[i] = structuredClone(sourceItem);
      }
    }
  }
}

