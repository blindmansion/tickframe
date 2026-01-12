import { describe, it, expect } from "bun:test";
import * as fc from "fast-check";
import { schema, number, string, boolean, array, map } from "tickframe";
import {
  DivergenceRecorder,
  DivergenceThresholds,
  computeDivergence,
  computePerFieldDivergence,
  assertDivergenceWithinBounds,
} from "tickframe/testing";

// =============================================================================
// computeDivergence Tests
// =============================================================================

describe("computeDivergence", () => {
  describe("number fields", () => {
    const numSchema = schema({ x: number() });

    it("returns 0 for identical values", () => {
      expect(computeDivergence(numSchema, { x: 5 }, { x: 5 })).toBe(0);
    });

    it("returns absolute difference for numbers", () => {
      expect(computeDivergence(numSchema, { x: 10 }, { x: 7 })).toBe(3);
      expect(computeDivergence(numSchema, { x: 7 }, { x: 10 })).toBe(3);
    });

    it("handles negative numbers", () => {
      expect(computeDivergence(numSchema, { x: -5 }, { x: 5 })).toBe(10);
    });

    it("handles zero", () => {
      expect(computeDivergence(numSchema, { x: 0 }, { x: 0 })).toBe(0);
      expect(computeDivergence(numSchema, { x: 0 }, { x: 5 })).toBe(5);
    });
  });

  describe("boolean fields", () => {
    const boolSchema = schema({ active: boolean() });

    it("returns 0 for same booleans", () => {
      expect(
        computeDivergence(boolSchema, { active: true }, { active: true })
      ).toBe(0);
      expect(
        computeDivergence(boolSchema, { active: false }, { active: false })
      ).toBe(0);
    });

    it("returns 1 for different booleans", () => {
      expect(
        computeDivergence(boolSchema, { active: true }, { active: false })
      ).toBe(1);
      expect(
        computeDivergence(boolSchema, { active: false }, { active: true })
      ).toBe(1);
    });
  });

  describe("string fields", () => {
    const strSchema = schema({ name: string() });

    it("returns 0 for same strings", () => {
      expect(
        computeDivergence(strSchema, { name: "alice" }, { name: "alice" })
      ).toBe(0);
    });

    it("returns 1 for different strings", () => {
      expect(
        computeDivergence(strSchema, { name: "alice" }, { name: "bob" })
      ).toBe(1);
    });
  });

  describe("array fields", () => {
    const arrSchema = schema({ values: array(number()) });

    it("returns 0 for identical arrays", () => {
      expect(
        computeDivergence(
          arrSchema,
          { values: [1, 2, 3] },
          { values: [1, 2, 3] }
        )
      ).toBe(0);
    });

    it("returns sum of element differences", () => {
      expect(
        computeDivergence(
          arrSchema,
          { values: [1, 2, 3] },
          { values: [1, 5, 3] }
        )
      ).toBe(3); // |2-5| = 3
    });

    it("handles different lengths", () => {
      expect(
        computeDivergence(arrSchema, { values: [1, 2] }, { values: [1, 2, 3] })
      ).toBe(1); // missing element
    });

    it("handles empty arrays", () => {
      expect(computeDivergence(arrSchema, { values: [] }, { values: [] })).toBe(
        0
      );
    });
  });

  describe("map fields", () => {
    const mapSchema = schema({ scores: map(number()) });

    it("returns 0 for identical maps", () => {
      const a = new Map([["alice", 100]]);
      const b = new Map([["alice", 100]]);
      expect(computeDivergence(mapSchema, { scores: a }, { scores: b })).toBe(
        0
      );
    });

    it("returns value difference for same keys", () => {
      const a = new Map([["alice", 100]]);
      const b = new Map([["alice", 90]]);
      expect(computeDivergence(mapSchema, { scores: a }, { scores: b })).toBe(
        10
      );
    });

    it("returns 1 for missing keys", () => {
      const a = new Map([["alice", 100]]);
      const b = new Map([
        ["alice", 100],
        ["bob", 50],
      ]);
      expect(computeDivergence(mapSchema, { scores: a }, { scores: b })).toBe(
        1
      );
    });
  });

  describe("nested objects", () => {
    const nestedSchema = schema({
      position: schema({ x: number(), y: number() }),
      name: string(),
    });

    it("sums divergence across all nested fields", () => {
      const a = { position: { x: 0, y: 0 }, name: "alice" };
      const b = { position: { x: 5, y: 3 }, name: "alice" };
      expect(computeDivergence(nestedSchema, a, b)).toBe(5 + 3); // x + y diff
    });

    it("includes non-numeric field divergence", () => {
      const a = { position: { x: 0, y: 0 }, name: "alice" };
      const b = { position: { x: 0, y: 0 }, name: "bob" };
      expect(computeDivergence(nestedSchema, a, b)).toBe(1); // name diff
    });
  });

  describe("property-based tests", () => {
    const testSchema = schema({ x: number(), y: number() });

    type TestState = typeof testSchema._type;

    const stateArb: fc.Arbitrary<TestState> = fc.record({
      x: fc.float({ noNaN: true, noDefaultInfinity: true }),
      y: fc.float({ noNaN: true, noDefaultInfinity: true }),
    });

    it("divergence is always non-negative", () => {
      fc.assert(
        fc.property(stateArb, stateArb, (a, b) => {
          expect(computeDivergence(testSchema, a, b)).toBeGreaterThanOrEqual(0);
        })
      );
    });

    it("divergence is symmetric", () => {
      fc.assert(
        fc.property(stateArb, stateArb, (a, b) => {
          expect(computeDivergence(testSchema, a, b)).toBeCloseTo(
            computeDivergence(testSchema, b, a),
            10
          );
        })
      );
    });

    it("divergence with self is zero", () => {
      fc.assert(
        fc.property(stateArb, (state) => {
          expect(computeDivergence(testSchema, state, state)).toBe(0);
        })
      );
    });

    it("satisfies triangle inequality (approximately)", () => {
      fc.assert(
        fc.property(stateArb, stateArb, stateArb, (a, b, c) => {
          const ab = computeDivergence(testSchema, a, b);
          const bc = computeDivergence(testSchema, b, c);
          const ac = computeDivergence(testSchema, a, c);

          // Triangle inequality: ac <= ab + bc
          //
          // For large IEEE-754 floats, rounding can cause tiny violations if we use a
          // fixed absolute tolerance. Use a scale-aware tolerance instead.
          const scale = Math.max(1, Math.abs(ab) + Math.abs(bc) + Math.abs(ac));
          const tol = 1e-12 * scale; // generous relative tolerance for float rounding
          expect(ac).toBeLessThanOrEqual(ab + bc + tol);
        })
      );
    });
  });
});

// =============================================================================
// computePerFieldDivergence Tests
// =============================================================================

describe("computePerFieldDivergence", () => {
  const testSchema = schema({
    x: number(),
    y: number(),
    name: string(),
  });

  it("returns per-field breakdown", () => {
    const a = { x: 0, y: 0, name: "alice" };
    const b = { x: 10, y: 5, name: "alice" };

    const perField = computePerFieldDivergence(testSchema, a, b);

    expect(perField.get("x")).toBe(10);
    expect(perField.get("y")).toBe(5);
    expect(perField.get("name")).toBe(0);
  });

  it("identifies which fields diverged", () => {
    const a = { x: 0, y: 0, name: "alice" };
    const b = { x: 0, y: 0, name: "bob" };

    const perField = computePerFieldDivergence(testSchema, a, b);

    expect(perField.get("x")).toBe(0);
    expect(perField.get("y")).toBe(0);
    expect(perField.get("name")).toBe(1);
  });
});

// =============================================================================
// DivergenceRecorder Tests
// =============================================================================

describe("DivergenceRecorder", () => {
  const testSchema = schema({ x: number(), y: number() });

  describe("basic recording", () => {
    it("starts with zero metrics", () => {
      const recorder = new DivergenceRecorder(testSchema);
      const metrics = recorder.getMetrics();

      expect(metrics.sampleCount).toBe(0);
      expect(metrics.currentDivergence).toBe(0);
      expect(metrics.maxDivergence).toBe(0);
      expect(metrics.averageDivergence).toBe(0);
      expect(metrics.correctionCount).toBe(0);
    });

    it("records divergence samples", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 5, y: 0 });
      recorder.record(1, { x: 10, y: 0 }, { x: 10, y: 3 });

      const metrics = recorder.getMetrics();
      expect(metrics.sampleCount).toBe(2);
      expect(metrics.currentDivergence).toBe(3);
    });

    it("tracks max divergence", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 5, y: 0 }); // 5
      recorder.record(1, { x: 0, y: 0 }, { x: 10, y: 10 }); // 20 (max)
      recorder.record(2, { x: 0, y: 0 }, { x: 2, y: 0 }); // 2

      const metrics = recorder.getMetrics();
      expect(metrics.maxDivergence).toBe(20);
      expect(metrics.worstTick).toBe(1);
    });

    it("computes average divergence", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 10, y: 0 }); // 10
      recorder.record(1, { x: 0, y: 0 }, { x: 20, y: 0 }); // 20
      recorder.record(2, { x: 0, y: 0 }, { x: 30, y: 0 }); // 30

      expect(recorder.getMetrics().averageDivergence).toBe(20);
    });

    it("counts corrections", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 0, y: 0 }); // 0 - no correction
      recorder.record(1, { x: 0, y: 0 }, { x: 5, y: 0 }); // 5 - correction
      recorder.record(2, { x: 0, y: 0 }, { x: 0, y: 0 }); // 0 - no correction
      recorder.record(3, { x: 0, y: 0 }, { x: 1, y: 0 }); // 1 - correction

      expect(recorder.getMetrics().correctionCount).toBe(2);
    });

    it("respects correction threshold", () => {
      const recorder = new DivergenceRecorder(testSchema, {
        correctionThreshold: 5,
      });

      recorder.record(0, { x: 0, y: 0 }, { x: 3, y: 0 }); // 3 - below threshold
      recorder.record(1, { x: 0, y: 0 }, { x: 6, y: 0 }); // 6 - above threshold
      recorder.record(2, { x: 0, y: 0 }, { x: 4, y: 0 }); // 4 - below threshold

      expect(recorder.getMetrics().correctionCount).toBe(1);
    });
  });

  describe("per-field tracking", () => {
    it("tracks max divergence per field", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 10, y: 5 });
      recorder.record(1, { x: 0, y: 0 }, { x: 5, y: 20 });

      const metrics = recorder.getMetrics();
      expect(metrics.perFieldMax.get("x")).toBe(10);
      expect(metrics.perFieldMax.get("y")).toBe(20);
    });
  });

  describe("history", () => {
    it("maintains history up to limit", () => {
      const recorder = new DivergenceRecorder(testSchema, { historySize: 3 });

      for (let i = 0; i < 5; i++) {
        recorder.record(i, { x: 0, y: 0 }, { x: i, y: 0 });
      }

      expect(recorder.getHistory().length).toBe(3);
    });

    it("can retrieve divergence at specific tick", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(10, { x: 0, y: 0 }, { x: 5, y: 0 });
      recorder.record(20, { x: 0, y: 0 }, { x: 10, y: 0 });

      expect(recorder.getDivergenceAtTick(10)).toBe(5);
      expect(recorder.getDivergenceAtTick(20)).toBe(10);
      expect(recorder.getDivergenceAtTick(15)).toBeUndefined();
    });

    it("can retrieve per-field divergence at tick", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(10, { x: 0, y: 0 }, { x: 5, y: 3 });

      const perField = recorder.getPerFieldDivergenceAtTick(10);
      expect(perField?.get("x")).toBe(5);
      expect(perField?.get("y")).toBe(3);
    });
  });

  describe("bounds checking", () => {
    it("isWithinBounds returns true when under threshold", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 5, y: 0 });

      expect(recorder.isWithinBounds(10)).toBe(true);
      expect(recorder.isWithinBounds(5)).toBe(true);
      expect(recorder.isWithinBounds(4)).toBe(false);
    });
  });

  describe("clear", () => {
    it("resets all state", () => {
      const recorder = new DivergenceRecorder(testSchema);

      recorder.record(0, { x: 0, y: 0 }, { x: 100, y: 0 });
      recorder.record(1, { x: 0, y: 0 }, { x: 50, y: 0 });

      recorder.clear();

      const metrics = recorder.getMetrics();
      expect(metrics.sampleCount).toBe(0);
      expect(metrics.maxDivergence).toBe(0);
      expect(metrics.correctionCount).toBe(0);
      expect(recorder.getHistory().length).toBe(0);
    });
  });

  describe("property-based tests", () => {
    const stateArb = fc.record({
      x: fc.float({
        noNaN: true,
        noDefaultInfinity: true,
        min: -1000,
        max: 1000,
      }),
      y: fc.float({
        noNaN: true,
        noDefaultInfinity: true,
        min: -1000,
        max: 1000,
      }),
    });

    it("max divergence >= current divergence", () => {
      fc.assert(
        fc.property(
          fc.array(fc.tuple(fc.nat(100), stateArb, stateArb), {
            minLength: 1,
            maxLength: 20,
          }),
          (samples) => {
            const recorder = new DivergenceRecorder(testSchema);

            for (const [tick, pred, auth] of samples) {
              recorder.record(tick, pred, auth);
            }

            const metrics = recorder.getMetrics();
            expect(metrics.maxDivergence).toBeGreaterThanOrEqual(
              metrics.currentDivergence - 0.0001
            );
          }
        )
      );
    });

    it("average divergence <= max divergence", () => {
      fc.assert(
        fc.property(
          fc.array(fc.tuple(fc.nat(100), stateArb, stateArb), {
            minLength: 1,
            maxLength: 20,
          }),
          (samples) => {
            const recorder = new DivergenceRecorder(testSchema);

            for (const [tick, pred, auth] of samples) {
              recorder.record(tick, pred, auth);
            }

            const metrics = recorder.getMetrics();
            expect(metrics.averageDivergence).toBeLessThanOrEqual(
              metrics.maxDivergence + 0.0001
            );
          }
        )
      );
    });

    it("correction count <= sample count", () => {
      fc.assert(
        fc.property(
          fc.array(fc.tuple(fc.nat(100), stateArb, stateArb), {
            minLength: 1,
            maxLength: 20,
          }),
          (samples) => {
            const recorder = new DivergenceRecorder(testSchema);

            for (const [tick, pred, auth] of samples) {
              recorder.record(tick, pred, auth);
            }

            const metrics = recorder.getMetrics();
            expect(metrics.correctionCount).toBeLessThanOrEqual(
              metrics.sampleCount
            );
          }
        )
      );
    });
  });
});

// =============================================================================
// assertDivergenceWithinBounds Tests
// =============================================================================

describe("assertDivergenceWithinBounds", () => {
  const testSchema = schema({ x: number() });

  it("does not throw when within bounds", () => {
    const recorder = new DivergenceRecorder(testSchema);
    recorder.record(0, { x: 0 }, { x: 5 });

    expect(() => assertDivergenceWithinBounds(recorder, 10)).not.toThrow();
  });

  it("throws when exceeding bounds", () => {
    const recorder = new DivergenceRecorder(testSchema);
    recorder.record(0, { x: 0 }, { x: 15 });

    expect(() => assertDivergenceWithinBounds(recorder, 10)).toThrow(
      /Divergence exceeded bounds/
    );
  });

  it("includes detailed information in error", () => {
    const recorder = new DivergenceRecorder(testSchema);
    recorder.record(5, { x: 0 }, { x: 20 });

    try {
      assertDivergenceWithinBounds(recorder, 10, "Prediction test");
      expect(true).toBe(false); // Should not reach here
    } catch (e) {
      const msg = (e as Error).message;
      expect(msg).toContain("Prediction test");
      expect(msg).toContain("20");
      expect(msg).toContain("allowed: 10");
      expect(msg).toContain("Worst tick: 5");
    }
  });
});

// =============================================================================
// DivergenceThresholds Tests
// =============================================================================

describe("DivergenceThresholds", () => {
  it("has expected ordering", () => {
    expect(DivergenceThresholds.TIGHT).toBeLessThan(
      DivergenceThresholds.NORMAL
    );
    expect(DivergenceThresholds.NORMAL).toBeLessThan(
      DivergenceThresholds.RELAXED
    );
    expect(DivergenceThresholds.RELAXED).toBeLessThan(
      DivergenceThresholds.LOOSE
    );
  });
});
