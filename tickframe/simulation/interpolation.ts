import type { FieldType } from "../schema";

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
  if ((field as unknown as { _tags?: { renderOnly?: true } })._tags?.renderOnly) {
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
