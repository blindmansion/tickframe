# Testing Infrastructure Refactor Tasks

This document outlines potential improvements to the testing infrastructure identified during the network simulation layer implementation.

---

## 1. Rename Harnesses for Clarity

**Priority**: Medium  
**Effort**: Low

### Current State

The two harness factories have similar names that don't clearly convey their differences:

```typescript
// tickframe/testing/harness.ts
createTestHarness()         // Instant message delivery
createNetworkTestHarness()  // Simulated network delays
```

### Proposed Change

Rename for explicitness:

```typescript
createInstantHarness()   // or keep as createTestHarness
createNetworkHarness()   // shorter, still clear
```

### Files to Modify

- `tickframe/testing/harness.ts` — Rename function and update JSDoc
- `tickframe/testing/index.ts` — Update exports
- `tests/harness.test.ts` — Update all usages
- `tests/loop.test.ts` — Update all usages

---

## 2. Reduce Code Duplication Between Harnesses

**Priority**: Low  
**Effort**: Medium

### Current State

`createTestHarness` (lines 244-337) and `createNetworkTestHarness` (lines 603-845) in `tickframe/testing/harness.ts` share significant logic:

- Creating server/client definitions from game definition
- Creating server runtime
- Client connection logic (transport wiring, render context, runtime creation)
- Disconnect logic
- Client tracking

The main differences are:
- Transport implementations (Mock vs Simulated)
- Time control (none vs ManualClock)
- Network methods (none vs advanceTime/drainNetwork/etc.)

### Proposed Refactor

Extract shared logic into a base factory:

```typescript
// Internal helper
function createHarnessBase<...>(
  game: GameDefinition<...>,
  config: C,
  options: RuntimeOptions,
  createTransports: () => { serverTransport, createClientTransport }
): HarnessBase<...> {
  // Shared: create definitions, create server runtime
  // Shared: connect/disconnect logic
  // Shared: client tracking
}

// Public APIs compose the base
export function createTestHarness<...>(...) {
  return createHarnessBase(..., createInstantTransports);
}

export function createNetworkTestHarness<...>(...) {
  const base = createHarnessBase(..., createSimulatedTransports);
  // Add: clock, advanceTime, drainNetwork, etc.
  return { ...base, clock, advanceTime, ... };
}
```

### Files to Modify

- `tickframe/testing/harness.ts` — Major refactor of both factory functions

### Considerations

- The `NetworkTestHarness` interface extends `TestHarness`-like functionality but adds network-specific methods
- The `NetworkTestClient` interface extends `TestClient` with simulator access
- Type inference for generics must be preserved

---

## 3. Add Comprehensive JSDoc Documentation

**Priority**: Medium  
**Effort**: Low

### Current State

The harnesses have basic JSDoc, but there's no guidance on **when to use which**.

### Proposed Addition

Add a documentation block at the top of `tickframe/testing/harness.ts`:

```typescript
/**
 * # Test Harness Selection Guide
 * 
 * ## createTestHarness (Instant Delivery)
 * 
 * Use when testing:
 * - Game logic (tick function correctness)
 * - Message encoding/decoding roundtrips
 * - Player join/leave lifecycle
 * - Any test where timing doesn't matter
 * 
 * Characteristics:
 * - Messages delivered immediately when sent
 * - No clock management required
 * - Fastest execution
 * 
 * ## createNetworkTestHarness (Simulated Network)
 * 
 * Use when testing:
 * - Latency compensation
 * - Prediction and reconciliation
 * - Packet loss recovery
 * - RTT-dependent behavior (TickSynchronizer)
 * - Any test where timing matters
 * 
 * Characteristics:
 * - Messages delayed based on NetworkConditions
 * - Requires ManualClock for time control
 * - Supports per-player network configuration
 * - Slightly more setup overhead
 */
```

### Files to Modify

- `tickframe/testing/harness.ts` — Add module-level documentation
- `tickframe/testing/index.ts` — Add brief guidance in exports section

---

## 4. Document Testing Philosophy

**Priority**: Low  
**Effort**: Low

### Current State

There's no documentation explaining the testing layer hierarchy.

### Proposed Addition

Create `docs/testing.md` or add to a project README:

```markdown
# Testing Architecture

## Test Layers

1. **Unit Tests** (no harness)
   - Test pure functions and data structures
   - Examples: buffers, schema, resimulation, comparison
   
2. **Integration Tests with Instant Harness**
   - Test component interactions with immediate delivery
   - Examples: harness mechanics, game logic
   
3. **Integration Tests with Network Harness**
   - Test timing-dependent sync behavior
   - Examples: latency compensation, packet loss recovery

## Choosing the Right Layer

| What You're Testing | Use |
|---------------------|-----|
| Pure function | Unit test (no harness) |
| Schema encode/decode | Unit test or instant harness |
| Tick function logic | Instant harness |
| Join/leave lifecycle | Instant harness |
| Latency handling | Network harness |
| Packet loss recovery | Network harness |
| TickSynchronizer integration | Network harness |
```

### Files to Create/Modify

- `docs/testing.md` — New file with testing philosophy

---

## 5. Scenario Helpers Type Safety

**Priority**: Low  
**Effort**: Low

### Current State

The scenario helpers in `tickframe/testing/scenarios.ts` are typed to only work with `NetworkTestHarness`. This is correct but could be confusing if someone tries to use them with the instant harness.

### Current Code

```typescript
// tickframe/testing/scenarios.ts
export function runTicks<...>(
  harness: NetworkTestHarness<S, I, C, R>,  // Only accepts network harness
  count: number
): void
```

### Proposed Improvement

Add a JSDoc note explaining why:

```typescript
/**
 * Run multiple server ticks with network delivery after each.
 * 
 * NOTE: Only works with NetworkTestHarness because it relies on
 * simulateServerTick() which handles time advancement and message delivery.
 * For instant harness, use a simple loop: `for (...) harness.server.doTick()`
 */
export function runTicks<...>(...)
```

### Files to Modify

- `tickframe/testing/scenarios.ts` — Add JSDoc to each helper

---

## Summary

| Task | Priority | Effort | Files |
|------|----------|--------|-------|
| Rename harnesses | Medium | Low | harness.ts, index.ts, tests |
| Reduce duplication | Low | Medium | harness.ts |
| Add JSDoc guidance | Medium | Low | harness.ts, index.ts |
| Document testing philosophy | Low | Low | docs/testing.md (new) |
| Scenario helpers JSDoc | Low | Low | scenarios.ts |

---

## Implementation Order (if doing all)

1. **JSDoc documentation** — No breaking changes, immediate value
2. **Rename harnesses** — Simple find/replace, clarifies API
3. **Scenario helpers JSDoc** — Quick addition
4. **Testing philosophy doc** — Can be done anytime
5. **Reduce duplication** — Larger refactor, do last
