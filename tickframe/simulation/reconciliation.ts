import type { FieldType, Schema } from "../schema";
import type { MapField, ArrayField } from "../schema/containers";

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
  const state = reconcileValue(schema, serverState, context.playerId);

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

