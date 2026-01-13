# Demo Integration Friction Points

This document captures friction points discovered while building the demo application. These are areas where tickframe could be improved to provide a better developer experience.

---

## Critical Issues

### 1. Silent Message Filtering on Client

**Location**: `tickframe/browser/transport.ts`

**Problem**: The client transport silently ignores non-binary WebSocket messages:

```typescript
private handleMessage(event: MessageEvent): void {
  if (!(event.data instanceof ArrayBuffer)) {
    return; // Silent drop - no warning, no error
  }
  // ...
}
```

**Impact**: When the server sends messages as text (e.g., Elysia's default Uint8Array behavior), the client:
- Shows `isConnected: true`
- Shows `isReady: false` forever
- Never renders anything
- Produces no errors or warnings

This cost significant debugging time. We had to add manual WebSocket message logging to discover the issue.

**Suggestion**: Log a warning or emit an error event when non-binary messages arrive:

```typescript
if (!(event.data instanceof ArrayBuffer)) {
  console.warn('[tickframe] Received non-binary WebSocket message. Expected ArrayBuffer.');
  return;
}
```

---

### 2. RTT Not Exposed

**Location**: `tickframe/network/sync.ts` (has RTT) vs `tickframe/browser/session.ts` (no access)

**Problem**: `TickSynchronizer` tracks smoothed RTT internally via ping/pong, but there's no way to access it from `GameSession` or `ClientRuntime`.

**Impact**: Cannot display RTT in game HUD, which is standard for multiplayer games.

**Current workaround**: Placeholder that always returns 0:

```typescript
rttInterval = setInterval(() => {
  setRtt(0); // Can't access actual RTT
}, 1000);
```

**Suggestion**: Expose RTT via `GameSession`:

```typescript
interface GameSession {
  // ... existing
  getRtt(): number;
  getJitter(): number;
}
```

---

## Documentation Gaps

### 3. Two-Phase Join Pattern Undocumented

**Problem**: The recommended join flow isn't documented:

1. HTTP: Client calls join endpoint
2. Server: Generates playerId, calls `runtime.playerJoined(playerId)`
3. Server: Returns playerId to client
4. Client: Opens WebSocket with playerId in query params
5. Server: Validates player exists, calls `registry.register(playerId, sendFn)`

This pattern makes sense (separates auth from connection) but required reading source code to understand.

**Suggestion**: Add integration guide documenting this flow with code examples.

---

### 4. "Ready" State Pattern Undocumented

**Problem**: The client starts with `isReady: false` and only becomes ready after receiving the first STATE message. This is mentioned in code comments but not in any guide.

If you call `doTick()` or `doRender()` before ready, you get:

```
Error: ClientRuntime.doTick() called before receiving initial state. Check isReady first.
```

**Suggestion**: Document in getting-started guide that:
- Client can connect but won't be "ready" until server sends first state
- Game loop should check `isReady` before rendering (ClientLoop does this automatically)
- This enables mid-game joining - server sends current state, not initial state

---

### 5. Room Lifecycle Not Addressed

**Problem**: tickframe provides per-room Runtime/Loop but platforms must implement:
- Room creation/destruction
- Empty room cleanup (grace periods)
- Player tracking across HTTP join and WS connect
- Room lookup by gameId/roomId

**Suggestion**: Provide reference `RoomManager` pattern or helper class.

---

## API Design Issues

### 6. Misleading Method Naming

**Problem**: We assumed `getInterpolatedState()` would exist alongside `getState()`. It doesn't - interpolation happens internally during `doRender()`.

The actual APIs:
- `getState()` - Returns current tick state
- `doRender(alpha)` - Internally interpolates and calls render function

**Suggestion**: Either:
- Add `getInterpolatedState(alpha)` for manual access
- Document that interpolation is internal-only

---

### 7. Config Type Boundary Awkward

**Problem**: When config comes from an API as `unknown`, passing to `connectToGame()` causes type errors:

```typescript
// config is unknown from API
const session = await connectToGame({
  game: game.clientDefinition,
  config, // Error: Type 'unknown' is not assignable to type 'Config'
  // ...
});
```

**Current workaround**: 

```typescript
// @ts-expect-error - config comes from API as unknown but matches game type
config,
```

**Suggestion**: Consider accepting `unknown` and validating internally, or provide a type helper.

---

### 8. Game Registry Typing Complex

**Problem**: Creating a typed game registry that works with heterogeneous games is difficult:

```typescript
// Wanted:
type GameRegistry<K extends string> = Record<K, Game<Schema, Input, Config>>;

// Reality - generics don't compose well across different games
// Had to use typeof inference:
const games = { arena: arenaGame } as const;
type GameId = keyof typeof games;
```

**Suggestion**: Provide a `createGameRegistry()` helper that handles typing.

---

## Platform-Specific Issues

### 9. Elysia/Bun Binary WebSocket Gotcha

**Problem**: Elysia's `ws.send(Uint8Array)` sends as text, not binary.

**Solution discovered**:

```typescript
// Wrong - sends as text
ws.send(data);

// Correct - sends as binary
ws.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
```

**Suggestion**: Document this in platform integration notes, or provide `ElysiaTransport` adapter.

---

### 10. Vite Monorepo Requires Manual Aliases

**Problem**: Vite doesn't resolve workspace packages automatically. Required:

```typescript
// vite.config.ts
resolve: {
  alias: {
    "tickframe": path.resolve(__dirname, "../../tickframe/index.ts"),
    "tickframe/browser": path.resolve(__dirname, "../../tickframe/browser/index.ts"),
  },
}
```

Also needed React deduplication:
```typescript
"react": path.resolve(__dirname, "node_modules/react"),
"react-dom": path.resolve(__dirname, "node_modules/react-dom"),
```

**Suggestion**: Document monorepo setup requirements.

---

## Missing Utilities

### 11. No Mouse Input Helper

**Problem**: `KeyboardState` is provided but mouse input is DIY.

**Implemented manually**:

```typescript
function useMouseInput(canvasRef: RefObject<HTMLCanvasElement>) {
  const mousePos = useRef({ x: 0, y: 0 });
  // ... event handling
  return mousePos;
}
```

**Suggestion**: Provide `MouseState` or `PointerState` helper.

---

### 12. No Server-Side Room Helper

**Problem**: Had to implement from scratch:
- `RoomManager` class
- Room creation with config merging
- Player add/remove coordination
- Empty room cleanup interval
- Graceful shutdown

**Suggestion**: Provide `createRoomManager()` or reference implementation.

---

## Summary

| Priority | Issue | Effort |
|----------|-------|--------|
| 🔴 High | Silent message filtering | Low |
| 🔴 High | RTT not exposed | Low |
| 🟡 Medium | Join flow undocumented | Low |
| 🟡 Medium | Ready state undocumented | Low |
| 🟡 Medium | Room lifecycle not addressed | Medium |
| 🟢 Low | Method naming clarity | Low |
| 🟢 Low | Config type boundary | Medium |
| 🟢 Low | Game registry typing | Medium |
| 🟢 Low | Mouse input helper | Low |
| 🟢 Low | Server room helper | Medium |
