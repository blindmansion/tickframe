import { describe, it, expect } from "bun:test";
import * as fc from "fast-check";
import {
  SmoothnessRecorder,
  MultiFieldSmoothnessTracker,
} from "tickframe/testing";

// =============================================================================
// SmoothnessRecorder Tests
// =============================================================================

describe("SmoothnessRecorder", () => {
  describe("basic recording", () => {
    it("starts with zero metrics", () => {
      const recorder = new SmoothnessRecorder();
      const metrics = recorder.getMetrics();

      expect(metrics.sampleCount).toBe(0);
      expect(metrics.averageVelocity).toBe(0);
      expect(metrics.maxVelocity).toBe(0);
      expect(metrics.jitterScore).toBe(0);
      expect(metrics.discontinuityCount).toBe(0);
      expect(metrics.totalDistance).toBe(0);
    });

    it("records samples and tracks count", () => {
      const recorder = new SmoothnessRecorder();

      recorder.record(0, 0);
      recorder.record(16, 10);
      recorder.record(32, 20);

      expect(recorder.getMetrics().sampleCount).toBe(3);
    });

    it("computes velocity correctly", () => {
      const recorder = new SmoothnessRecorder();

      // Move 100 units in 100ms = 1 unit/ms
      recorder.record(0, 0);
      recorder.record(100, 100);

      const metrics = recorder.getMetrics();
      expect(metrics.averageVelocity).toBeCloseTo(1.0, 5);
      expect(metrics.maxVelocity).toBeCloseTo(1.0, 5);
    });

    it("computes total distance correctly", () => {
      const recorder = new SmoothnessRecorder();

      recorder.record(0, 0);
      recorder.record(10, 50); // +50
      recorder.record(20, 30); // -20 (still 20 distance)
      recorder.record(30, 100); // +70

      expect(recorder.getMetrics().totalDistance).toBe(50 + 20 + 70);
    });

    it("detects discontinuities", () => {
      const recorder = new SmoothnessRecorder({
        discontinuityThreshold: 5, // 5 units per ms
      });

      recorder.record(0, 0);
      recorder.record(10, 10); // 1 unit/ms - ok
      recorder.record(20, 20); // 1 unit/ms - ok
      recorder.record(30, 120); // 10 units/ms - discontinuity!
      recorder.record(40, 130); // 1 unit/ms - ok

      const metrics = recorder.getMetrics();
      expect(metrics.discontinuityCount).toBe(1);
      expect(metrics.maxDiscontinuity).toBe(100);
    });

    it("tracks max velocity", () => {
      const recorder = new SmoothnessRecorder();

      recorder.record(0, 0);
      recorder.record(10, 10); // 1 unit/ms
      recorder.record(20, 50); // 4 units/ms (max)
      recorder.record(30, 55); // 0.5 units/ms

      expect(recorder.getMetrics().maxVelocity).toBeCloseTo(4.0, 5);
    });
  });

  describe("jitter calculation", () => {
    it("returns zero jitter for constant velocity", () => {
      const recorder = new SmoothnessRecorder();

      // Perfect constant velocity: 1 unit/ms
      for (let t = 0; t <= 100; t += 10) {
        recorder.record(t, t);
      }

      const metrics = recorder.getMetrics();
      expect(metrics.jitterScore).toBeCloseTo(0, 5);
    });

    it("returns non-zero jitter for varying velocity", () => {
      const recorder = new SmoothnessRecorder();

      // Alternating velocities: fast, slow, fast, slow
      recorder.record(0, 0);
      recorder.record(10, 50); // 5 units/ms
      recorder.record(20, 55); // 0.5 units/ms
      recorder.record(30, 105); // 5 units/ms
      recorder.record(40, 110); // 0.5 units/ms

      const metrics = recorder.getMetrics();
      expect(metrics.jitterScore).toBeGreaterThan(0);
    });

    it("higher jitter for more erratic motion", () => {
      const smoothRecorder = new SmoothnessRecorder();
      const erraticRecorder = new SmoothnessRecorder();

      // Smooth: consistent velocity
      for (let t = 0; t <= 100; t += 10) {
        smoothRecorder.record(t, t);
      }

      // Erratic: random velocity changes
      erraticRecorder.record(0, 0);
      erraticRecorder.record(10, 100);
      erraticRecorder.record(20, 50);
      erraticRecorder.record(30, 200);
      erraticRecorder.record(40, 0);

      expect(erraticRecorder.getMetrics().jitterScore).toBeGreaterThan(
        smoothRecorder.getMetrics().jitterScore
      );
    });
  });

  describe("acceleration tracking", () => {
    it("detects constant acceleration", () => {
      const recorder = new SmoothnessRecorder();

      // Accelerating motion: v increases by 1 each step
      // Position: 0, 10, 30, 60, 100 (velocity: 1, 2, 3, 4)
      recorder.record(0, 0);
      recorder.record(10, 10); // v = 1
      recorder.record(20, 30); // v = 2
      recorder.record(30, 60); // v = 3
      recorder.record(40, 100); // v = 4

      const metrics = recorder.getMetrics();
      expect(metrics.averageAcceleration).toBeCloseTo(0.1, 2); // 1 unit/ms per 10ms
    });
  });

  describe("window management", () => {
    it("respects window size limit", () => {
      const recorder = new SmoothnessRecorder({ windowSize: 5 });

      for (let i = 0; i < 10; i++) {
        recorder.record(i * 10, i);
      }

      expect(recorder.getSamples().length).toBe(5);
    });

    it("clear resets all state", () => {
      const recorder = new SmoothnessRecorder();

      recorder.record(0, 0);
      recorder.record(10, 100);
      recorder.record(20, 200);

      recorder.clear();

      const metrics = recorder.getMetrics();
      expect(metrics.sampleCount).toBe(0);
      expect(metrics.totalDistance).toBe(0);
      expect(metrics.maxVelocity).toBe(0);
      expect(recorder.getSamples().length).toBe(0);
    });
  });

  describe("property-based tests", () => {
    it("total distance is always non-negative", () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.tuple(
              fc.nat(10000), // timestamp
              fc.float({ min: -1000, max: 1000, noNaN: true })
            ),
            { minLength: 2, maxLength: 50 }
          ),
          (samples) => {
            // Sort by timestamp
            samples.sort((a, b) => a[0] - b[0]);

            const recorder = new SmoothnessRecorder();
            for (const [t, v] of samples) {
              recorder.record(t, v);
            }

            expect(recorder.getMetrics().totalDistance).toBeGreaterThanOrEqual(
              0
            );
          }
        )
      );
    });

    it("max velocity is always >= average velocity magnitude", () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.tuple(
              fc.nat(10000),
              fc.float({ min: -100, max: 100, noNaN: true })
            ),
            { minLength: 2, maxLength: 30 }
          ),
          (samples) => {
            samples.sort((a, b) => a[0] - b[0]);

            // Ensure unique timestamps
            const unique: [number, number][] = [];
            let lastT = -1;
            for (const [t, v] of samples) {
              if (t > lastT) {
                unique.push([t, v]);
                lastT = t;
              }
            }

            if (unique.length < 2) return;

            const recorder = new SmoothnessRecorder();
            for (const [t, v] of unique) {
              recorder.record(t, v);
            }

            const metrics = recorder.getMetrics();
            expect(metrics.maxVelocity).toBeGreaterThanOrEqual(
              Math.abs(metrics.averageVelocity) - 0.0001
            );
          }
        )
      );
    });

    it("jitter score is always non-negative", () => {
      fc.assert(
        fc.property(
          fc.array(
            fc.tuple(
              fc.nat(1000),
              fc.float({ min: -100, max: 100, noNaN: true })
            ),
            { minLength: 2, maxLength: 20 }
          ),
          (samples) => {
            samples.sort((a, b) => a[0] - b[0]);

            const recorder = new SmoothnessRecorder();
            for (const [t, v] of samples) {
              recorder.record(t, v);
            }

            expect(recorder.getMetrics().jitterScore).toBeGreaterThanOrEqual(0);
          }
        )
      );
    });
  });
});

// =============================================================================
// MultiFieldSmoothnessTracker Tests
// =============================================================================

describe("MultiFieldSmoothnessTracker", () => {
  it("tracks multiple fields independently", () => {
    const tracker = new MultiFieldSmoothnessTracker(["x", "y"]);

    tracker.record(0, { x: 0, y: 0 });
    tracker.record(10, { x: 100, y: 10 });

    const xMetrics = tracker.getMetrics("x");
    const yMetrics = tracker.getMetrics("y");

    expect(xMetrics?.maxVelocity).toBeCloseTo(10, 5); // 100 units in 10ms
    expect(yMetrics?.maxVelocity).toBeCloseTo(1, 5); // 10 units in 10ms
  });

  it("computes aggregate jitter across fields", () => {
    const tracker = new MultiFieldSmoothnessTracker(["x", "y"]);

    // x is smooth, y is erratic
    tracker.record(0, { x: 0, y: 0 });
    tracker.record(10, { x: 10, y: 100 });
    tracker.record(20, { x: 20, y: 10 });
    tracker.record(30, { x: 30, y: 200 });

    const aggregateJitter = tracker.getAggregateJitter();
    expect(aggregateJitter).toBeGreaterThan(0);
  });

  it("counts total discontinuities", () => {
    const tracker = new MultiFieldSmoothnessTracker(["x", "y"], {
      discontinuityThreshold: 5,
    });

    tracker.record(0, { x: 0, y: 0 });
    tracker.record(10, { x: 100, y: 10 }); // x discontinuity
    tracker.record(20, { x: 110, y: 200 }); // y discontinuity

    expect(tracker.getTotalDiscontinuities()).toBe(2);
  });

  it("can add fields dynamically", () => {
    const tracker = new MultiFieldSmoothnessTracker(["x"]);

    tracker.addField("y");

    tracker.record(0, { x: 0, y: 0 });
    tracker.record(10, { x: 10, y: 20 });

    expect(tracker.getMetrics("y")).toBeDefined();
  });

  it("getAllMetrics returns all field metrics", () => {
    const tracker = new MultiFieldSmoothnessTracker(["x", "y", "z"]);

    tracker.record(0, { x: 0, y: 0, z: 0 });
    tracker.record(10, { x: 10, y: 20, z: 30 });

    const allMetrics = tracker.getAllMetrics();
    expect(allMetrics.size).toBe(3);
    expect(allMetrics.has("x")).toBe(true);
    expect(allMetrics.has("y")).toBe(true);
    expect(allMetrics.has("z")).toBe(true);
  });
});
