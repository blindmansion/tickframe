import type { FieldType } from "../schema";
import type { NetworkTestHarness, NetworkTestClient } from "./harness";
import type { NetworkConditions } from "./network";

// =============================================================================
// Test Scenario Helpers
// =============================================================================

/**
 * Run multiple server ticks with network delivery after each.
 *
 * @param harness - The network test harness
 * @param count - Number of ticks to run
 */
export function runTicks<
  S extends FieldType<unknown>,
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
 * @param harness - The network test harness
 * @param playerId - The player ID to connect
 * @returns The connected and ready test client
 */
export function connectAndSync<
  S extends FieldType<unknown>,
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
 * Network conditions are restored after the callback completes.
 *
 * @param harness - The network test harness
 * @param playerId - The player to partition
 * @param fn - The function to run during the partition
 */
export function withPartition<
  S extends FieldType<unknown>,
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
 * @param harness - The network test harness
 * @param playerId - The player to affect
 * @param latency - The spike latency in ms
 * @param fn - The function to run during the spike
 */
export function withLatencySpike<
  S extends FieldType<unknown>,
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
 * Advances time in increments until ready or timeout.
 *
 * @param harness - The network test harness
 * @param client - The test client to wait for
 * @param timeoutMs - Maximum time to wait (default: 5000ms)
 * @param stepMs - Time increment per check (default: 10ms)
 * @throws Error if client doesn't become ready within timeout
 */
export function waitForReady<
  S extends FieldType<unknown>,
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
 * Send input from a client and advance time to ensure it reaches the server.
 *
 * @param harness - The network test harness
 * @param client - The test client sending input
 * @param input - The input to send
 */
export function sendInputAndDeliver<
  S extends FieldType<unknown>,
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
 * @param harness - The network test harness
 * @param client - The test client to measure RTT for
 * @returns The measured RTT in milliseconds
 */
export function measureRTT<
  S extends FieldType<unknown>,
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
