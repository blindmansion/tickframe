import type { FieldType } from "../schema";

// =============================================================================
// State Equality Comparison
// =============================================================================

/**
 * Compare two values for equality using the schema structure.
 * Handles Maps, nested objects, and arrays correctly.
 *
 * @param schema - The schema describing the value structure
 * @param a - First value to compare
 * @param b - Second value to compare
 * @returns true if the values are deeply equal according to the schema
 */
export function stateEquals<T>(schema: FieldType<T>, a: T, b: T): boolean {
  return valuesEqual(schema, a, b);
}

function valuesEqual(
  field: FieldType<unknown>,
  a: unknown,
  b: unknown
): boolean {
  // Handle identical references (including both undefined/null)
  if (a === b) {
    return true;
  }

  // If one is null/undefined and the other isn't, they're not equal
  if (a == null || b == null) {
    return false;
  }

  switch (field._kind) {
    case "number": {
      const numA = a as number;
      const numB = b as number;
      // Handle NaN (NaN !== NaN in JS, but we want NaN to equal NaN)
      if (Number.isNaN(numA) && Number.isNaN(numB)) {
        return true;
      }
      return numA === numB;
    }

    case "boolean":
    case "string": {
      return a === b;
    }

    case "array": {
      const arrA = a as unknown[];
      const arrB = b as unknown[];

      if (arrA.length !== arrB.length) {
        return false;
      }

      const itemField = (field as { _item?: FieldType<unknown> })._item;
      if (!itemField) {
        // Fallback to reference equality if no item schema
        return arrA === arrB;
      }

      for (let i = 0; i < arrA.length; i++) {
        if (!valuesEqual(itemField, arrA[i], arrB[i])) {
          return false;
        }
      }
      return true;
    }

    case "map": {
      const mapA = a as Map<string, unknown>;
      const mapB = b as Map<string, unknown>;

      if (mapA.size !== mapB.size) {
        return false;
      }

      const valueField = (field as { _value?: FieldType<unknown> })._value;
      if (!valueField) {
        // Fallback to reference equality if no value schema
        return mapA === mapB;
      }

      for (const [key, valA] of mapA) {
        if (!mapB.has(key)) {
          return false;
        }
        if (!valuesEqual(valueField, valA, mapB.get(key))) {
          return false;
        }
      }
      return true;
    }

    case "object": {
      const objA = a as Record<string, unknown>;
      const objB = b as Record<string, unknown>;

      const fields = (field as { _fields?: Record<string, FieldType<unknown>> })
        ._fields;
      if (!fields) {
        // Fallback to reference equality if no fields schema
        return objA === objB;
      }

      for (const key of Object.keys(fields)) {
        if (!valuesEqual(fields[key], objA[key], objB[key])) {
          return false;
        }
      }
      return true;
    }

    default:
      // Unknown field kind, fall back to reference equality
      return a === b;
  }
}
