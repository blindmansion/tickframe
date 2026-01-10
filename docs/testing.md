# Testing Architecture

This document describes the testing infrastructure for Tickframe and provides guidance on how to test different aspects of your game.

## Directory Structure

```
tests/
├── fixtures/           # Shared test fixtures
│   └── games.ts        # Reusable game definitions
├── unit/               # Unit tests (no harness needed)
│   ├── buffers.test.ts # InputBuffer, StateBuffer
│   ├── comparison.test.ts # stateEquals
│   ├── map.test.ts     # Map schema type
│   ├── ref.test.ts     # Ref schema type
│   ├── resimulation.test.ts # gatherInputs, resimulate
│   ├── sync.test.ts    # ManualClock, TickSynchronizer
│   ├── server.test.ts  # Server transport, registry
│   └── browser.test.ts # Client transport, input handling
└── integration/        # Integration tests (use harnesses)
    ├── harness.test.ts # createTestHarness functionality
    ├── loop.test.ts    # ServerLoop lifecycle
    └── network.test.ts # createNetworkHarness, NetworkSimulator
```

### Shared Fixtures

The `tests/fixtures/games.ts` file contains reusable game definitions:

- **`minimalGame`** — Simplest possible game (just tracks tick count)
- **`inputGame`** — Game where input modifies state value
- **`playerGame`** — Game with player join/leave and per-player state
- **`resimGame`** — Game for testing resimulation (x, y coordinates)

Use these in your integration tests instead of defining games inline:

```typescript
import { playerGame } from "../fixtures/games";
import { createTestHarness } from "tickframe/testing";

const harness = createTestHarness(playerGame, {});
```

## Test Layers

Tickframe tests are organized into three layers, each appropriate for different types of testing:

### 1. Unit Tests (No Harness)

Test pure functions and data structures in isolation.

**Examples:**
- Buffer operations (InputBuffer, StateBuffer)
- Schema encode/decode
- Resimulation logic
- State comparison (stateEquals)

```typescript
import { describe, it, expect } from "bun:test";
import { StateBuffer } from "tickframe";

describe("StateBuffer", () => {
  it("stores and retrieves state", () => {
    const buffer = new StateBuffer(schema, 64);
    buffer.store(0, { x: 10 });
    expect(buffer.load(0)).toEqual({ x: 10 });
  });
});
```

### 2. Integration Tests with Instant Harness

Test component interactions with immediate message delivery. Use when network timing doesn't matter.

**Examples:**
- Game logic (tick function correctness)
- Message encoding/decoding roundtrips
- Player join/leave lifecycle

```typescript
import { createTestHarness } from "tickframe/testing";

describe("player lifecycle", () => {
  it("adds player on connect after tick", () => {
    const harness = createTestHarness(game, config);
    
    harness.connect("alice");
    expect(harness.server.getState().players).toHaveLength(0);
    
    harness.server.doTick();
    expect(harness.server.getState().players).toHaveLength(1);
  });
});
```

### 3. Integration Tests with Network Harness

Test timing-dependent synchronization behavior with simulated network delays.

**Examples:**
- Latency compensation
- Prediction and reconciliation
- Packet loss recovery
- RTT-dependent behavior

```typescript
import { createNetworkHarness, WIFI, connectAndSync } from "tickframe/testing";
import { ManualClock } from "tickframe";

describe("latency handling", () => {
  it("client receives state after network delay", () => {
    const clock = new ManualClock();
    const harness = createNetworkHarness({
      game,
      config: {},
      clock,
      defaultConditions: { ...WIFI, latency: 50 },
    });
    
    const alice = harness.connect("alice");
    harness.server.doTick();
    
    // State is queued but not delivered
    expect(alice.runtime.isReady).toBe(false);
    
    // After latency passes
    harness.advanceTime(50);
    expect(alice.runtime.isReady).toBe(true);
  });
});
```

## Choosing the Right Layer

| What You're Testing | Use |
|---------------------|-----|
| Pure function (buffer, schema) | Unit test (no harness) |
| Schema encode/decode | Unit test or instant harness |
| Tick function logic | Instant harness |
| Join/leave lifecycle | Instant harness |
| Latency handling | Network harness |
| Packet loss recovery | Network harness |
| TickSynchronizer integration | Network harness |
| Prediction/reconciliation | Network harness |

## Harness Selection Guide

### createTestHarness (Instant Delivery)

**Use when:**
- Testing game logic (tick function correctness)
- Testing message encoding/decoding roundtrips
- Testing player join/leave lifecycle
- Any test where network timing doesn't matter

**Characteristics:**
- Messages delivered immediately when sent
- No clock management required
- Fastest execution, simplest setup

```typescript
const harness = createTestHarness(game, config);
harness.connect("alice");
harness.server.doTick(); // Alice immediately receives state
expect(harness.clients["alice"].runtime.isReady).toBe(true);
```

### createNetworkHarness (Simulated Network)

**Use when:**
- Testing latency compensation
- Testing prediction and reconciliation
- Testing packet loss recovery
- Testing RTT-dependent behavior
- Any test where network timing matters

**Characteristics:**
- Messages delayed based on NetworkConditions
- Requires ManualClock for time control
- Supports per-player network configuration
- Use `advanceTime()` or `drainNetwork()` to deliver messages

```typescript
const clock = new ManualClock();
const harness = createNetworkHarness({
  game,
  config: {},
  clock,
  defaultConditions: WIFI,
});

harness.connect("alice");
harness.server.doTick();      // State queued but not delivered
harness.advanceTime(50);       // Deliver after latency
// or: harness.drainNetwork(); // Deliver all pending messages
```

## Network Condition Presets

The testing module provides several network condition presets:

| Preset | Latency | Jitter | Packet Loss | Use Case |
|--------|---------|--------|-------------|----------|
| `INSTANT` | 0ms | 0ms | 0% | Baseline, no delays |
| `LAN` | 2ms | 1ms | 0% | Local network |
| `WIFI` | 30ms | 10ms | 0.1% | Typical home WiFi |
| `MOBILE` | 100ms | 30ms | 1% | Mobile 4G/LTE |
| `BAD_MOBILE` | 300ms | 100ms | 5% | Poor mobile connection |

## Scenario Helpers

The testing module provides helper functions for common test scenarios:

```typescript
import {
  runTicks,
  connectAndSync,
  withPartition,
  withLatencySpike,
  waitForReady,
  measureRTT,
} from "tickframe/testing";

// Run multiple server ticks with delivery
runTicks(harness, 10);

// Connect and wait for client to be ready
const alice = connectAndSync(harness, "alice");

// Simulate network partition
withPartition(harness, "alice", () => {
  runTicks(harness, 5); // Alice receives nothing
});

// Simulate latency spike
withLatencySpike(harness, "alice", 500, () => {
  runTicks(harness, 3); // 500ms latency
});
```

## Best Practices

1. **Start with unit tests** for pure functions — they're fastest and most focused.

2. **Use instant harness by default** for integration tests unless you specifically need network simulation.

3. **Use network harness sparingly** — only when testing timing-dependent behavior.

4. **Prefer `connectAndSync()`** over manual connect + tick + drain when you just need a ready client.

5. **Use `drainNetwork()`** when you want all pending messages delivered regardless of timing.

6. **Use `advanceTime(ms)`** when you need precise control over when messages arrive.

7. **Test edge cases** with `withPartition()` and `withLatencySpike()` to verify your game handles network issues gracefully.
