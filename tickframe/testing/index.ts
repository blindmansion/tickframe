// =============================================================================
// Test Harness
// =============================================================================

// Basic test harness (instant message delivery)
export { createTestHarness } from "./harness";
export type { TestClient, TestHarness, TestRenderContext } from "./harness";

// Network test harness (simulated delays)
export { createNetworkTestHarness } from "./harness";
export type {
  NetworkTestHarness,
  NetworkTestHarnessOptions,
  NetworkTestClient,
} from "./harness";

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
