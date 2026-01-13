import type { FieldType } from "../schema";
import type { MapField, ArrayField } from "../schema/containers";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = import("../schema").Schema<any, any>;

// =============================================================================
// Interpolation
// =============================================================================

/**
 * Interpolate between two values using the field's interpolation function.
 * Falls back to sensible defaults when no custom interpolator is defined.
 *
 * @param field - The field type describing the value
 * @param a - The start value (t=0)
 * @param b - The end value (t=1)
 * @param t - Interpolation factor, typically 0-1
 */
export function interpolate<T>(field: FieldType<T>, a: T, b: T, t: number): T {
  return interpolateValue(field, a, b, t) as T;
}

function interpolateValue(
  field: FieldType<unknown>,
  a: unknown,
  b: unknown,
  t: number
): unknown {
  // renderOnly fields are frame-driven, not tick-driven. Pass through the
  // current state's value (b) rather than interpolating.
  if (
    (field as unknown as { _tags?: { renderOnly?: true } })._tags?.renderOnly
  ) {
    return b;
  }

  // Use custom interpolator if provided
  if (field._interpolate) {
    return field._interpolate(a, b, t);
  }

  // Default behavior based on field kind
  switch (field._kind) {
    case "number": {
      // Handle edge cases to avoid floating-point precision issues
      if (t <= 0) return a;
      if (t >= 1) return b;
      const numA = a as number;
      const numB = b as number;
      return numA + (numB - numA) * t;
    }
    case "boolean":
    case "string": {
      // Snap at halfway point
      return t < 0.5 ? a : b;
    }
    case "array": {
      // Snap at halfway - array interpolation is complex
      return t < 0.5 ? a : b;
    }
    case "map": {
      // Interpolate map entries by key
      const mapA = a as Map<string, unknown>;
      const mapB = b as Map<string, unknown>;
      const result = new Map<string, unknown>();
      const valueField = (field as { _value?: FieldType<unknown> })._value;

      if (valueField) {
        // Get all keys from both maps
        const allKeys = new Set([...mapA.keys(), ...mapB.keys()]);
        for (const key of allKeys) {
          const valA = mapA.get(key);
          const valB = mapB.get(key);

          if (valA !== undefined && valB !== undefined) {
            // Key exists in both - interpolate
            result.set(key, interpolateValue(valueField, valA, valB, t));
          } else if (valB !== undefined) {
            // Key only in B - snap based on t
            if (t >= 0.5) result.set(key, valB);
          } else if (valA !== undefined) {
            // Key only in A - snap based on t
            if (t < 0.5) result.set(key, valA);
          }
        }
      }
      return result;
    }
    case "object": {
      // Recursively interpolate each field
      const objA = a as Record<string, unknown>;
      const objB = b as Record<string, unknown>;
      const result: Record<string, unknown> = {};
      // Access _fields directly since we know it's an object type
      const fields = (field as { _fields?: Record<string, FieldType<unknown>> })
        ._fields;
      if (fields) {
        for (const key of Object.keys(fields).sort()) {
          result[key] = interpolateValue(fields[key], objA[key], objB[key], t);
        }
      }
      return result;
    }
  }
}

// =============================================================================
// Common Interpolation Functions
// =============================================================================

/**
 * Linear interpolation for numbers.
 */
export const lerp = (a: number, b: number, t: number): number =>
  a + (b - a) * t;

/**
 * Spherical linear interpolation for angles (in radians).
 * Handles wraparound correctly.
 */
export const lerpAngle = (a: number, b: number, t: number): number => {
  const TAU = Math.PI * 2;
  let delta = (((b - a) % TAU) + TAU) % TAU;
  if (delta > Math.PI) delta -= TAU;
  return a + delta * t;
};

/**
 * Snap interpolation - jumps to b at t >= threshold.
 */
export const snap =
  (threshold = 0.5) =>
  <T>(a: T, b: T, t: number): T =>
    t < threshold ? a : b;

// =============================================================================
// Ownership-Aware Render Interpolation
// =============================================================================

/**
 * Context for render interpolation that handles owned and non-owned objects differently.
 */
export interface RenderInterpolationContext<S> {
  /** The local player's ID */
  playerId: string;
  /** Previous predicted state (for owned objects) */
  prevState: S;
  /** Current predicted state (for owned objects) */
  currState: S;
  /** Client tick alpha (0-1, for owned objects) */
  clientAlpha: number;
  /** Previous server snapshot state (for non-owned objects) */
  prevServerState: S | undefined;
  /** Current server snapshot state (for non-owned objects) */
  currServerState: S | undefined;
  /** Server snapshot alpha (0-1, for non-owned objects) */
  serverAlpha: number;
}

/**
 * Interpolate game state for rendering, handling owned and non-owned objects differently.
 *
 * - Owned objects: Interpolate between prevState and currState using clientAlpha
 * - Non-owned objects: Interpolate between server snapshots using serverAlpha
 *
 * This enables smooth motion for remote entities while preserving prediction for local player.
 */
export function interpolateForRender<S extends AnySchema>(
  schema: S,
  context: RenderInterpolationContext<S["_type"]>
): S["_type"] {
  const {
    playerId,
    prevState,
    currState,
    clientAlpha,
    prevServerState,
    currServerState,
    serverAlpha,
  } = context;

  // If no server snapshots available, fall back to client-only interpolation
  if (!prevServerState || !currServerState) {
    return interpolateValue(
      schema,
      prevState,
      currState,
      clientAlpha
    ) as S["_type"];
  }

  return interpolateForRenderValue(
    schema,
    prevState,
    currState,
    clientAlpha,
    prevServerState,
    currServerState,
    serverAlpha,
    playerId,
    false // not owned by default
  ) as S["_type"];
}

/**
 * Recursively interpolate values, choosing source based on ownership.
 */
function interpolateForRenderValue(
  field: FieldType<unknown>,
  prevClient: unknown,
  currClient: unknown,
  clientAlpha: number,
  prevServer: unknown,
  currServer: unknown,
  serverAlpha: number,
  playerId: string,
  isOwned: boolean
): unknown {
  // renderOnly fields are frame-driven, pass through current value
  if (
    (field as unknown as { _tags?: { renderOnly?: true } })._tags?.renderOnly
  ) {
    return currClient;
  }

  switch (field._kind) {
    case "object":
      return interpolateForRenderObject(
        field as AnySchema,
        prevClient as Record<string, unknown>,
        currClient as Record<string, unknown>,
        clientAlpha,
        prevServer as Record<string, unknown>,
        currServer as Record<string, unknown>,
        serverAlpha,
        playerId,
        isOwned
      );

    case "map":
      return interpolateForRenderMap(
        field as MapField<unknown, FieldType<unknown>>,
        prevClient as Map<string, unknown>,
        currClient as Map<string, unknown>,
        clientAlpha,
        prevServer as Map<string, unknown>,
        currServer as Map<string, unknown>,
        serverAlpha,
        playerId
      );

    case "array":
      return interpolateForRenderArray(
        field as ArrayField<unknown, FieldType<unknown>>,
        prevClient as unknown[],
        currClient as unknown[],
        clientAlpha,
        prevServer as unknown[],
        currServer as unknown[],
        serverAlpha,
        playerId
      );

    default:
      // Primitive types - use owned or non-owned source
      if (isOwned) {
        return interpolateValue(field, prevClient, currClient, clientAlpha);
      } else {
        return interpolateValue(field, prevServer, currServer, serverAlpha);
      }
  }
}

/**
 * Interpolate an object, checking for ownership.
 */
function interpolateForRenderObject(
  schema: AnySchema,
  prevClient: Record<string, unknown>,
  currClient: Record<string, unknown>,
  clientAlpha: number,
  prevServer: Record<string, unknown>,
  currServer: Record<string, unknown>,
  serverAlpha: number,
  playerId: string,
  parentIsOwned: boolean
): Record<string, unknown> {
  // Check if this object is owned by the local player
  const predictField = schema._predictField;
  let objectIsOwned = parentIsOwned;

  if (predictField !== undefined) {
    // Check against both client and server state for ownership
    const ownerInClient = currClient[predictField];
    const ownerInServer = currServer[predictField];
    if (ownerInClient === playerId || ownerInServer === playerId) {
      objectIsOwned = true;
    }
  }

  const result: Record<string, unknown> = {};

  for (const key of schema.getFieldKeys()) {
    const fieldSchema = schema.getField(key);
    if (!fieldSchema) continue;

    result[key] = interpolateForRenderValue(
      fieldSchema,
      prevClient[key],
      currClient[key],
      clientAlpha,
      prevServer[key],
      currServer[key],
      serverAlpha,
      playerId,
      objectIsOwned
    );
  }

  return result;
}

/**
 * Interpolate a map, handling per-entry ownership.
 */
function interpolateForRenderMap(
  mapField: MapField<unknown, FieldType<unknown>>,
  prevClient: Map<string, unknown>,
  currClient: Map<string, unknown>,
  clientAlpha: number,
  prevServer: Map<string, unknown>,
  currServer: Map<string, unknown>,
  serverAlpha: number,
  playerId: string
): Map<string, unknown> {
  const result = new Map<string, unknown>();
  const valueSchema = mapField._value;
  const keysAreOwners = mapField._predictKeys === true;
  const predictField = mapField._predictField;

  // Get all keys from all maps
  const allKeys = new Set([
    ...prevClient.keys(),
    ...currClient.keys(),
    ...prevServer.keys(),
    ...currServer.keys(),
  ]);

  for (const key of allKeys) {
    const prevClientVal = prevClient.get(key);
    const currClientVal = currClient.get(key);
    const prevServerVal = prevServer.get(key);
    const currServerVal = currServer.get(key);

    // Determine if this entry is owned by the local player
    let entryIsOwned = false;
    if (keysAreOwners) {
      entryIsOwned = key === playerId;
    } else if (predictField !== undefined) {
      // Check ownership from either client or server value
      const ownerFromClient = (currClientVal as Record<string, unknown>)?.[
        predictField
      ];
      const ownerFromServer = (currServerVal as Record<string, unknown>)?.[
        predictField
      ];
      entryIsOwned =
        ownerFromClient === playerId || ownerFromServer === playerId;
    }

    if (entryIsOwned) {
      // Owned: interpolate from client state (but preserve renderOnly fields)
      if (prevClientVal !== undefined && currClientVal !== undefined) {
        result.set(
          key,
          interpolateForRenderValue(
            valueSchema,
            prevClientVal,
            currClientVal,
            clientAlpha,
            prevServerVal,
            currServerVal,
            serverAlpha,
            playerId,
            true
          )
        );
      } else if (currClientVal !== undefined) {
        result.set(key, currClientVal);
      } else if (prevClientVal !== undefined && clientAlpha < 0.5) {
        result.set(key, prevClientVal);
      }
    } else {
      // Non-owned: interpolate from server snapshots for authoritative fields,
      // but preserve renderOnly fields from client state (server snapshots do not carry them).
      if (prevServerVal !== undefined && currServerVal !== undefined) {
        result.set(
          key,
          interpolateForRenderValue(
            valueSchema,
            prevClientVal,
            currClientVal,
            clientAlpha,
            prevServerVal,
            currServerVal,
            serverAlpha,
            playerId,
            false
          )
        );
      } else if (currServerVal !== undefined) {
        // Entry only in current server - snap based on alpha
        if (serverAlpha >= 0.5) {
          result.set(
            key,
            interpolateForRenderValue(
              valueSchema,
              prevClientVal,
              currClientVal,
              clientAlpha,
              currServerVal,
              currServerVal,
              1,
              playerId,
              false
            )
          );
        }
      } else if (prevServerVal !== undefined) {
        // Entry only in previous server - snap based on alpha
        if (serverAlpha < 0.5) {
          result.set(
            key,
            interpolateForRenderValue(
              valueSchema,
              prevClientVal,
              currClientVal,
              clientAlpha,
              prevServerVal,
              prevServerVal,
              1,
              playerId,
              false
            )
          );
        }
      }
    }
  }

  return result;
}

/**
 * Interpolate an array, handling per-item ownership.
 */
function interpolateForRenderArray(
  arrayField: ArrayField<unknown, FieldType<unknown>>,
  prevClient: unknown[],
  currClient: unknown[],
  clientAlpha: number,
  prevServer: unknown[],
  currServer: unknown[],
  serverAlpha: number,
  playerId: string
): unknown[] {
  const itemSchema = arrayField._item;
  const predictField = arrayField._predictField;

  // For arrays, we need to handle length differences
  // Use server array as the canonical length for non-owned items
  const serverLength = Math.max(prevServer.length, currServer.length);
  const clientLength = Math.max(prevClient.length, currClient.length);
  const maxLength = Math.max(serverLength, clientLength);

  const result: unknown[] = [];

  for (let i = 0; i < maxLength; i++) {
    const prevClientItem = prevClient[i];
    const currClientItem = currClient[i];
    const prevServerItem = prevServer[i];
    const currServerItem = currServer[i];

    // Determine if this item is owned
    let itemIsOwned = false;
    if (predictField !== undefined) {
      const ownerFromClient = (currClientItem as Record<string, unknown>)?.[
        predictField
      ];
      const ownerFromServer = (currServerItem as Record<string, unknown>)?.[
        predictField
      ];
      itemIsOwned =
        ownerFromClient === playerId || ownerFromServer === playerId;
    }

    if (itemIsOwned) {
      // Owned: use client state
      if (prevClientItem !== undefined && currClientItem !== undefined) {
        result.push(
          interpolateForRenderValue(
            itemSchema,
            prevClientItem,
            currClientItem,
            clientAlpha,
            prevServerItem,
            currServerItem,
            serverAlpha,
            playerId,
            true
          )
        );
      } else if (currClientItem !== undefined) {
        result.push(currClientItem);
      }
    } else {
      // Non-owned: use server snapshots
      if (prevServerItem !== undefined && currServerItem !== undefined) {
        result.push(
          interpolateForRenderValue(
            itemSchema,
            prevClientItem,
            currClientItem,
            clientAlpha,
            prevServerItem,
            currServerItem,
            serverAlpha,
            playerId,
            false
          )
        );
      } else if (currServerItem !== undefined && serverAlpha >= 0.5) {
        result.push(
          interpolateForRenderValue(
            itemSchema,
            prevClientItem,
            currClientItem,
            clientAlpha,
            currServerItem,
            currServerItem,
            1,
            playerId,
            false
          )
        );
      } else if (prevServerItem !== undefined && serverAlpha < 0.5) {
        result.push(
          interpolateForRenderValue(
            itemSchema,
            prevClientItem,
            currClientItem,
            clientAlpha,
            prevServerItem,
            prevServerItem,
            1,
            playerId,
            false
          )
        );
      }
    }
  }

  return result;
}
