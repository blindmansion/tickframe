import type { FieldType, Schema } from "../schema";
import type { NetworkTestHarness, NetworkTestClient } from "./harness";
import type { NetworkConditions } from "./network";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Test Scenario Helpers
// =============================================================================
//
// These helpers simplify common testing patterns when using NetworkTestHarness.
//
// NOTE: These helpers only work with NetworkTestHarness because they rely on
// time-based message delivery (simulateServerTick, advanceTime, drainNetwork).
// For the instant harness, use simple loops: `for (...) harness.server.doTick()`
//
// =============================================================================

/**
 * Run multiple server ticks with network delivery after each.
 *
 * Each tick advances the clock by the tick interval and delivers all pending
 * messages, simulating a realistic game loop with network delays.
 *
 * NOTE: Only works with NetworkTestHarness. For instant harness, use:
 * ```ts
 * for (let i = 0; i < count; i++) harness.server.doTick();
 * ```
 *
 * @param harness - The network test harness
 * @param count - Number of ticks to run
 */
export function runTicks<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(harness: NetworkTestHarness<S, I, C, R>, count: number): void {
  for (let i = 0; i < count; i++) {
    harness.simulateServerTick();
  }
}

/**
 * Connect a player and advance time until they receive initial state.
 *
 * This is a convenience function that:
 * 1. Calls harness.connect(playerId)
 * 2. Runs a server tick to process the join and broadcast state
 * 3. Drains the network to ensure the client receives the state
 *
 * After this function returns, the client is guaranteed to be ready
 * (client.runtime.isReady === true).
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @param harness - The network test harness
 * @param playerId - The player ID to connect
 * @returns The connected and ready test client
 */
export function connectAndSync<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  playerId: string
): NetworkTestClient<S, I, C, R> {
  const client = harness.connect(playerId);

  // Run a server tick to process join and broadcast state
  harness.simulateServerTick();

  // Drain network to ensure client receives state
  harness.drainNetwork();

  return client;
}

/**
 * Simulate a network partition (100% packet loss) for a player during a callback.
 *
 * Sets 100% packet loss in both directions for the specified player, runs the
 * callback, then restores the original network conditions. This is useful for
 * testing how the game handles temporary disconnections.
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @example
 * ```ts
 * withPartition(harness, "alice", () => {
 *   // All messages to/from alice are dropped here
 *   runTicks(harness, 5);
 * });
 * // Network restored, alice will receive next state update
 * ```
 *
 * @param harness - The network test harness
 * @param playerId - The player to partition
 * @param fn - The function to run during the partition
 */
export function withPartition<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  playerId: string,
  fn: () => void
): void {
  const client = harness.clients[playerId];
  if (!client) {
    throw new Error(`Player "${playerId}" is not connected`);
  }

  // Save current conditions
  const prevToServer = client.toServerSimulator.conditions;
  const prevFromServer = client.fromServerSimulator.conditions;

  // Set 100% packet loss
  const partition: NetworkConditions = {
    latency: 0,
    jitter: 0,
    packetLoss: 1,
    packetDuplication: 0,
    allowReordering: false,
  };

  client.setToServerConditions(partition);
  client.setFromServerConditions(partition);

  try {
    fn();
  } finally {
    // Restore conditions
    client.setToServerConditions(prevToServer);
    client.setFromServerConditions(prevFromServer);
  }
}

/**
 * Simulate a temporary latency spike for a player during a callback.
 *
 * Increases latency to the specified value in both directions for the player,
 * runs the callback, then restores the original conditions. This is useful for
 * testing how the game handles sudden network degradation.
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @example
 * ```ts
 * withLatencySpike(harness, "alice", 500, () => {
 *   // Alice's messages now have 500ms latency
 *   runTicks(harness, 3);
 * });
 * // Latency restored to original value
 * ```
 *
 * @param harness - The network test harness
 * @param playerId - The player to affect
 * @param latency - The spike latency in ms
 * @param fn - The function to run during the spike
 */
export function withLatencySpike<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  playerId: string,
  latency: number,
  fn: () => void
): void {
  const client = harness.clients[playerId];
  if (!client) {
    throw new Error(`Player "${playerId}" is not connected`);
  }

  // Save current conditions
  const prevToServer = client.toServerSimulator.conditions;
  const prevFromServer = client.fromServerSimulator.conditions;

  // Apply latency spike
  const spikeConditions: NetworkConditions = {
    ...prevFromServer,
    latency,
    jitter: Math.min(latency * 0.2, prevFromServer.jitter),
  };

  client.setToServerConditions(spikeConditions);
  client.setFromServerConditions(spikeConditions);

  try {
    fn();
  } finally {
    // Restore conditions
    client.setToServerConditions(prevToServer);
    client.setFromServerConditions(prevFromServer);
  }
}

/**
 * Wait for a client to be ready (receive initial state from server).
 *
 * Advances the clock in small increments, flushing the network each time,
 * until the client's runtime.isReady becomes true or the timeout is reached.
 *
 * This is useful when you need fine-grained control over the connection
 * process, or when testing timeout behavior. For most tests, prefer
 * {@link connectAndSync} which handles this automatically.
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @param harness - The network test harness
 * @param client - The test client to wait for
 * @param timeoutMs - Maximum time to wait (default: 5000ms)
 * @param stepMs - Time increment per check (default: 10ms)
 * @throws Error if client doesn't become ready within timeout
 */
export function waitForReady<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  client: NetworkTestClient<S, I, C, R>,
  timeoutMs = 5000,
  stepMs = 10
): void {
  const startTime = harness.clock.now();

  while (!client.runtime.isReady) {
    if (harness.clock.now() - startTime > timeoutMs) {
      throw new Error(
        `Client did not become ready within ${timeoutMs}ms`
      );
    }
    harness.advanceTime(stepMs);
  }
}

/**
 * Send input from a client and drain the network to ensure it reaches the server.
 *
 * This is a convenience function that calls client.runtime.sendInput() and then
 * drains the network to deliver the message. Useful when you want to ensure
 * the server has received input before checking state.
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @param harness - The network test harness
 * @param client - The test client sending input
 * @param input - The input to send
 */
export function sendInputAndDeliver<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  client: NetworkTestClient<S, I, C, R>,
  input: Parameters<typeof client.runtime.sendInput>[0]
): void {
  client.runtime.sendInput(input);
  harness.drainNetwork();
}

/**
 * Measure the round-trip time for a ping/pong exchange.
 *
 * Sends a ping from the client, drains the network to deliver it to the server
 * and back, then calculates the RTT based on when the pong was received.
 *
 * NOTE: Only works with NetworkTestHarness.
 *
 * @example
 * ```ts
 * alice.setToServerConditions({ ...INSTANT, latency: 25 });
 * alice.setFromServerConditions({ ...INSTANT, latency: 25 });
 * const rtt = measureRTT(harness, alice);
 * expect(rtt).toBeGreaterThanOrEqual(50); // 25ms each way
 * ```
 *
 * @param harness - The network test harness
 * @param client - The test client to measure RTT for
 * @returns The measured RTT in milliseconds
 */
export function measureRTT<
  S extends AnySchema,
  I extends FieldType<unknown>,
  C,
  R
>(
  harness: NetworkTestHarness<S, I, C, R>,
  client: NetworkTestClient<S, I, C, R>
): number {
  const startTime = harness.clock.now();
  const pingTimestamp = startTime;

  // Send ping
  client.runtime.sendPing(pingTimestamp);

  // Drain to deliver ping to server and pong back to client
  harness.drainNetwork();

  // The pong timestamp tells us when the ping was sent
  const pongTimestamp = client.runtime.lastPongTimestamp;
  if (pongTimestamp === undefined) {
    throw new Error("No pong received");
  }

  // RTT is current time minus when ping was sent
  return harness.clock.now() - pongTimestamp;
}
