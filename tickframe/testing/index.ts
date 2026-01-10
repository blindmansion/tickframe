// =============================================================================
// Test Harnesses
// =============================================================================
//
// Two harness factories are available:
//
// - createTestHarness:   Instant delivery, for game logic and lifecycle tests
// - createNetworkHarness: Simulated delays, for latency/sync behavior tests
//
// See tickframe/testing/harness.ts for detailed selection guidance.
// =============================================================================

// Instant message delivery — use for game logic, encoding, lifecycle tests
export { createTestHarness } from "./harness";
export type { TestClient, TestHarness, TestRenderContext } from "./harness";

// Simulated network delays — use for latency, prediction, packet loss tests
export { createNetworkHarness } from "./harness";
export type {
  NetworkTestHarness,
  NetworkTestHarnessOptions,
  NetworkTestClient,
} from "./harness";

// Backwards compatibility alias (deprecated, use createNetworkHarness)
export { createNetworkHarness as createNetworkTestHarness } from "./harness";

// =============================================================================
// Network Simulation
// =============================================================================

export {
  // Condition presets
  INSTANT,
  LAN,
  WIFI,
  MOBILE,
  BAD_MOBILE,
  // Classes
  SeededRandom,
  MessageQueue,
  NetworkSimulator,
} from "./network";
export type { NetworkConditions, QueuedMessage } from "./network";

// =============================================================================
// Test Scenario Helpers
// =============================================================================

export {
  runTicks,
  connectAndSync,
  withPartition,
  withLatencySpike,
  waitForReady,
  sendInputAndDeliver,
  measureRTT,
} from "./scenarios";

// =============================================================================
// Smoothness Metrics
// =============================================================================
//
// Track numeric values over time to measure motion quality.
// Use SmoothnessRecorder for single values, MultiFieldSmoothnessTracker for multiple.
// =============================================================================

export { SmoothnessRecorder, MultiFieldSmoothnessTracker } from "./smoothness";
export type {
  SmoothnessMetrics,
  SmoothnessRecorderOptions,
} from "./smoothness";

// =============================================================================
// Divergence Metrics
// =============================================================================
//
// Compare predicted vs authoritative state to measure prediction accuracy.
// Use DivergenceRecorder to track divergence over time.
// =============================================================================

export {
  DivergenceRecorder,
  DivergenceThresholds,
  computeDivergence,
  computePerFieldDivergence,
  assertDivergenceWithinBounds,
} from "./divergence";
export type {
  DivergenceMetrics,
  DivergenceRecorderOptions,
} from "./divergence";
