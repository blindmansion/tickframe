/**
 * Property-based tests using fast-check.
 *
 * These tests verify invariants that should hold for ALL possible inputs,
 * not just hand-picked examples. fast-check generates random inputs and
 * shrinks failing cases to minimal reproductions.
 */

import { describe, it, expect } from "bun:test";
import * as fc from "fast-check";
import {
  schema,
  number,
  string,
  boolean,
  stateEquals,
  StateBuffer,
  InputBuffer,
  interpolate,
} from "tickframe";

// =============================================================================
// Schema Property Tests
// =============================================================================

describe("Schema Properties", () => {
  const testSchema = schema({
    x: number(),
    y: number(),
    name: string(),
    active: boolean(),
  });

  type TestState = typeof testSchema._type;

  // Arbitrary for generating valid states
  const stateArbitrary: fc.Arbitrary<TestState> = fc.record({
    x: fc.float({ noNaN: true, noDefaultInfinity: true }),
    y: fc.float({ noNaN: true, noDefaultInfinity: true }),
    name: fc.string(),
    active: fc.boolean(),
  });

  describe("stateEquals", () => {
    it("is reflexive: stateEquals(a, a) === true", () => {
      fc.assert(
        fc.property(stateArbitrary, (state) => {
          expect(stateEquals(testSchema, state, state)).toBe(true);
        })
      );
    });

    it("is symmetric: stateEquals(a, b) === stateEquals(b, a)", () => {
      fc.assert(
        fc.property(stateArbitrary, stateArbitrary, (a, b) => {
          expect(stateEquals(testSchema, a, b)).toBe(
            stateEquals(testSchema, b, a)
          );
        })
      );
    });

    it("detects any field difference", () => {
      fc.assert(
        fc.property(
          stateArbitrary,
          fc.oneof(
            fc.record({
              field: fc.constant("x" as const),
              value: fc.float({ noNaN: true, noDefaultInfinity: true }),
            }),
            fc.record({
              field: fc.constant("y" as const),
              value: fc.float({ noNaN: true, noDefaultInfinity: true }),
            }),
            fc.record({
              field: fc.constant("name" as const),
              value: fc.string(),
            }),
            fc.record({
              field: fc.constant("active" as const),
              value: fc.boolean(),
            })
          ),
          (state, change) => {
            const modified = { ...state, [change.field]: change.value };
            // If the value actually changed, stateEquals should return false
            if (state[change.field] !== change.value) {
              expect(stateEquals(testSchema, state, modified)).toBe(false);
            }
          }
        )
      );
    });
  });

  describe("encode/decode roundtrip", () => {
    it("decode(encode(state)) === state", () => {
      fc.assert(
        fc.property(stateArbitrary, (state) => {
          // Create buffer large enough for the encoded state
          const size = testSchema.calcSize(state);
          const buffer = new Uint8Array(size);
          const view = new DataView(buffer.buffer);

          // Encode
          const bytesWritten = testSchema.encode(state, view, buffer, 0);
          expect(bytesWritten).toBe(size);

          // Decode
          const { value: decoded, bytesRead } = testSchema.decode(
            view,
            buffer,
            0
          );
          expect(bytesRead).toBe(size);

          // Verify roundtrip
          expect(stateEquals(testSchema, state, decoded)).toBe(true);
        })
      );
    });

    it("encoding is deterministic", () => {
      fc.assert(
        fc.property(stateArbitrary, (state) => {
          const size = testSchema.calcSize(state);
          const buffer1 = new Uint8Array(size);
          const buffer2 = new Uint8Array(size);
          const view1 = new DataView(buffer1.buffer);
          const view2 = new DataView(buffer2.buffer);

          testSchema.encode(state, view1, buffer1, 0);
          testSchema.encode(state, view2, buffer2, 0);

          expect(buffer1).toEqual(buffer2);
        })
      );
    });
  });
});

// =============================================================================
// Buffer Property Tests
// =============================================================================

describe("StateBuffer Properties", () => {
  const testSchema = schema({
    x: number(),
    y: number(),
  });

  type TestState = typeof testSchema._type;

  const stateArbitrary: fc.Arbitrary<TestState> = fc.record({
    x: fc.float({ noNaN: true, noDefaultInfinity: true }),
    y: fc.float({ noNaN: true, noDefaultInfinity: true }),
  });

  it("stores and retrieves any sequence of states correctly", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(1000), stateArbitrary), {
          minLength: 1,
          maxLength: 50,
        }),
        (entries) => {
          const buffer = new StateBuffer(testSchema);

          // Store all entries
          for (const [tick, state] of entries) {
            buffer.save(tick, state);
          }

          // The last entry for each tick should be retrievable
          const tickToState = new Map<number, TestState>();
          for (const [tick, state] of entries) {
            tickToState.set(tick, state);
          }

          for (const [tick, expectedState] of tickToState) {
            const loaded = buffer.load(tick);
            if (loaded !== undefined) {
              expect(stateEquals(testSchema, loaded, expectedState)).toBe(true);
            }
          }
        }
      )
    );
  });

  it("maintains correct size after operations", () => {
    fc.assert(
      fc.property(fc.array(fc.nat(100), { minLength: 0, maxLength: 30 }), (ticks) => {
        const buffer = new StateBuffer(testSchema);
        const uniqueTicks = new Set<number>();

        for (const tick of ticks) {
          buffer.save(tick, { x: tick, y: tick });
          uniqueTicks.add(tick);
        }

        expect(buffer.size).toBe(uniqueTicks.size);
      })
    );
  });
});

describe("InputBuffer Properties", () => {
  it("retrieves stored inputs correctly", () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(
            fc.nat(100),
            fc.record({
              dx: fc.float({ noNaN: true, noDefaultInfinity: true }),
              dy: fc.float({ noNaN: true, noDefaultInfinity: true }),
            })
          ),
          { minLength: 1, maxLength: 20 }
        ),
        (entries) => {
          const buffer = new InputBuffer<{ dx: number; dy: number }>();

          // Store all inputs
          for (const [tick, input] of entries) {
            buffer.set(tick, input, 1000 + tick * 50);
          }

          // Build expected state (last input per tick)
          const expected = new Map<number, { dx: number; dy: number }>();
          for (const [tick, input] of entries) {
            expected.set(tick, input);
          }

          // Verify retrieval
          for (const [tick, expectedInput] of expected) {
            const retrieved = buffer.get(tick);
            if (retrieved !== undefined) {
              expect(retrieved.dx).toBe(expectedInput.dx);
              expect(retrieved.dy).toBe(expectedInput.dy);
            }
          }
        }
      )
    );
  });

  it("getRange returns all inputs in range", () => {
    fc.assert(
      fc.property(
        fc.array(fc.nat(50), { minLength: 1, maxLength: 20 }),
        (ticks) => {
          const buffer = new InputBuffer<{ value: number }>();

          // Store inputs at each tick
          for (const tick of ticks) {
            buffer.set(tick, { value: tick * 2 }, 1000 + tick * 50);
          }

          // Get range from min to max
          const uniqueTicks = [...new Set(ticks)].sort((a, b) => a - b);
          if (uniqueTicks.length > 0) {
            const min = uniqueTicks[0];
            const max = uniqueTicks[uniqueTicks.length - 1];
            const range = buffer.getRange(min, max);

            // All unique ticks should be in the range
            expect(range.length).toBe(uniqueTicks.length);
          }
        }
      )
    );
  });
});

// =============================================================================
// Interpolation Property Tests
// =============================================================================

describe("Interpolation Properties", () => {
  const testSchema = schema({
    x: number(),
    y: number(),
  });

  type TestState = typeof testSchema._type;

  const stateArbitrary: fc.Arbitrary<TestState> = fc.record({
    x: fc.float({ min: -1000, max: 1000, noNaN: true }),
    y: fc.float({ min: -1000, max: 1000, noNaN: true }),
  });

  it("t=0 returns 'from' state, t=1 returns 'to' state", () => {
    fc.assert(
      fc.property(stateArbitrary, stateArbitrary, (from, to) => {
        const result0 = interpolate(testSchema, from, to, 0);
        const result1 = interpolate(testSchema, from, to, 1);

        expect(stateEquals(testSchema, result0, from)).toBe(true);
        expect(stateEquals(testSchema, result1, to)).toBe(true);
      })
    );
  });

  it("interpolation is monotonic for t in [0, 1]", () => {
    fc.assert(
      fc.property(
        stateArbitrary,
        stateArbitrary,
        fc.float({ min: 0, max: 1, noNaN: true }),
        fc.float({ min: 0, max: 1, noNaN: true }),
        (from, to, t1, t2) => {
          const tMin = Math.min(t1, t2);
          const tMax = Math.max(t1, t2);

          const resultMin = interpolate(testSchema, from, to, tMin);
          const resultMax = interpolate(testSchema, from, to, tMax);

          // For each field, the interpolated value should be between from and to
          // and resultMin.x should be closer to from.x than resultMax.x (or equal)
          if (from.x <= to.x) {
            expect(resultMin.x).toBeLessThanOrEqual(resultMax.x + 0.0001);
          } else {
            expect(resultMin.x).toBeGreaterThanOrEqual(resultMax.x - 0.0001);
          }
        }
      )
    );
  });

  it("t=0.5 produces midpoint for linear interpolation", () => {
    fc.assert(
      fc.property(stateArbitrary, stateArbitrary, (from, to) => {
        const mid = interpolate(testSchema, from, to, 0.5);

        // Allow small floating point tolerance
        expect(mid.x).toBeCloseTo((from.x + to.x) / 2, 5);
        expect(mid.y).toBeCloseTo((from.y + to.y) / 2, 5);
      })
    );
  });
});
