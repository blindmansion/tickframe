# Demo Implementation Plan

This document outlines the implementation plan for the full-stack tickframe demo application.

## Status: COMPLETE ✅ - All Phases Done

---

## Guidelines

These principles guide the implementation:

1. **Use CLI for package installation** — Always use `bun add` to install packages rather than manually editing `package.json`. This ensures correct version resolution and lockfile updates.

2. **Keep UI extremely simple** — The primary goal is demonstrating tickframe integration, not building a polished product. Minimal styling, no fancy components. The home page just needs a game list with buttons to join/create rooms.

3. **No tests for the demo** — Testing is out of scope for this demo application.

4. **Focus on tickframe ergonomics** — The demo should clearly show what a platform needs to implement to integrate with tickframe, serving as both a reference and a way to test game functionality.

5. **Use Eden for type-safe API** — Leverage Elysia's built-in Eden integration for end-to-end type safety between server and client.

---

## Overview

A Bun workspace monorepo demonstrating tickframe integration with:

- **`@demo/games`** — Game registry with server/client definitions
- **`@demo/server`** — Elysia + WebSocket server with room management
- **`@demo/client`** — React + Vite + Tailwind + TanStack Router/Query + Zustand

**Route pattern**: `/:gameId/:roomId` (e.g., `/arena/AEFR`) → creates or joins room

---

## Key Decisions

| Decision              | Choice                                                                       |
| --------------------- | ---------------------------------------------------------------------------- |
| Player ID assignment  | Server-assigned via HTTP join endpoint (pre-WebSocket)                       |
| Config/options        | Hardcoded defaults from registry, overridable via URL query params           |
| Config override rules | Query params only apply when creating a new room; ignored for existing rooms |
| Room lifecycle        | Grace period of 2-3 minutes when empty before destruction                    |
| CORS strategy         | Elysia CORS plugin                                                           |
| API typing            | Eden treaty for end-to-end type safety                                       |
| Welcome message       | JSON via HTTP response (not WebSocket); includes playerId, config, options   |

---

## Tickframe Exports Reference

These are the relevant exports from tickframe that the demo will use. All imports use the package name (`"tickframe"`, `"tickframe/browser"`, `"tickframe/server"`) rather than file paths.

### From `"tickframe"` (core)

Used by **games**, **server**, and **client**.

| Export                                                               | Purpose                                             |
| -------------------------------------------------------------------- | --------------------------------------------------- |
| `defineGame`                                                         | Define a complete game (schema, tick, render, etc.) |
| `toServerDefinition`                                                 | Extract server-only definition from a game          |
| `toClientDefinition`                                                 | Extract client definition from a game               |
| `createServerRuntime`                                                | Factory to create ServerRuntime                     |
| `createClientRuntime`                                                | Factory to create ClientRuntime                     |
| `DEFAULT_RUNTIME_OPTIONS`                                            | Default tick rate, etc.                             |
| `schema`                                                             | Schema builder for game state                       |
| `number`, `boolean`, `string`, `map`, `array`, `nested`, `id`, `idx` | Field type builders                                 |
| `lerp`, `lerpAngle`, `snap`                                          | Interpolation functions for schema fields           |

**Types:**

| Type Export         | Purpose                             |
| ------------------- | ----------------------------------- |
| `Infer<S>`          | Infer TypeScript type from schema   |
| `RenderView<S>`     | State type for render function      |
| `TickView<S>`       | State type for tick function        |
| `ApplyInputView<S>` | State type for applyInput function  |
| `RuntimeOptions`    | Tick rate and other runtime config  |
| `ServerDefinition`  | Type of server-side game definition |
| `ClientDefinition`  | Type of client-side game definition |
| `GameDefinition`    | Type of complete game definition    |

### From `"tickframe/server"`

Used by **server** only.

| Export                     | Purpose                                         |
| -------------------------- | ----------------------------------------------- |
| `ServerLoop`               | Drives server tick loop at fixed rate           |
| `WebSocketServerTransport` | Implements `ServerTransport` for any WS library |
| `MapConnectionRegistry`    | Simple Map-based connection registry            |

**Types:**

| Type Export          | Purpose                            |
| -------------------- | ---------------------------------- |
| `ServerLoopOptions`  | Options for ServerLoop constructor |
| `ConnectionRegistry` | Interface for connection lookup    |
| `WebSocketSend`      | Type for send function in registry |

### From `"tickframe/browser"`

Used by **client** only.

| Export                     | Purpose                                       |
| -------------------------- | --------------------------------------------- |
| `connectToGame`            | High-level: create transport + runtime + loop |
| `ClientLoop`               | Drives client tick loop with rAF              |
| `WebSocketClientTransport` | Implements `ClientTransport` for browser WS   |
| `KeyboardState`            | Simple keyboard state tracker                 |
| `InputCollector`           | Accumulates input between ticks               |

**Types:**

| Type Export             | Purpose                                |
| ----------------------- | -------------------------------------- |
| `GameSession`           | Return type of `connectToGame`         |
| `ConnectOptions`        | Options for `connectToGame`            |
| `ClientLoopOptions`     | Options for ClientLoop constructor     |
| `InputCollectorOptions` | Options for InputCollector constructor |

### Notes

_Export ergonomics notes will go here_

---

## Phase 1: Monorepo & Games Registry Setup

### Status: COMPLETE

### 1.1 Create workspace root `demo/package.json`

**File**: `demo/package.json`

```json
{
  "name": "tickframe-demo",
  "private": true,
  "workspaces": ["games", "server", "client"]
}
```

### 1.2 Create games package `demo/games/package.json`

**File**: `demo/games/package.json`

```json
{
  "name": "@demo/games",
  "type": "module",
  "exports": {
    ".": "./index.ts",
    "./arena": "./arena/index.ts"
  },
  "dependencies": {
    "tickframe": "workspace:*"
  }
}
```

### 1.3 Create games registry `demo/games/index.ts`

**File**: `demo/games/index.ts`

Registry pattern that exports:

- `games` object keyed by gameId
- Each entry contains: `id`, `name`, `serverDefinition`, `clientDefinition`, `defaultConfig`, `runtimeOptions`
- Type exports for `GameId`, `GameRegistryEntry`

### Notes

- Used `link:../..` instead of `workspace:*` for tickframe dependency since games is a nested workspace
- Created `tsconfig.json` for games package with path mappings to resolve tickframe
- Simplified registry types - let TypeScript infer the full types rather than trying to define a common interface
- Updated client/server package names to `@demo/client` and `@demo/server` for workspace consistency

---

## Phase 2: Server Implementation

### Status: COMPLETE

### 2.1 Update server dependencies

Install via CLI in `demo/server`:

```bash
bun add @demo/games tickframe @elysiajs/cors
```

### 2.2 Room Manager

**File**: `demo/server/src/rooms.ts`

Implements:

- `Room` interface: `{ runtime, loop, transport, registry, config, options, playerCount, createdAt, lastActivity }`
- `RoomManager` class:
  - `Map<roomKey, Room>` where `roomKey = "${gameId}:${roomId}"`
  - `getRoom(gameId, roomId)` — returns existing room or undefined
  - `createRoom(gameId, roomId, configOverrides?)` — creates new room with config
  - `destroyRoom(roomKey)` — stops loop, cleans up
  - `startCleanupInterval()` — periodically removes empty rooms past grace period
  - Grace period: 2-3 minutes

### 2.3 HTTP Join Endpoint

**File**: `demo/server/src/index.ts`

The join flow happens via HTTP before WebSocket connection:

`POST /api/games/:gameId/rooms/:roomId/join`

Query params (only applied if room doesn't exist yet):

- `?tickRate=60` → runtime options override
- `?playerSpeed=10` → game config override

Response (JSON):

```typescript
{
  playerId: string; // Server-generated
  config: Config; // Resolved config (defaults + overrides if new room)
  options: RuntimeOptions;
  isNewRoom: boolean; // Whether this request created the room
}
```

This endpoint:

1. Gets or creates room (config overrides only applied on creation)
2. Generates unique player ID
3. Calls `runtime.playerJoined(playerId)` — but player isn't "connected" yet
4. Returns join info to client

### 2.4 WebSocket Handler

**File**: `demo/server/src/ws.ts`

WebSocket route: `GET /ws/:gameId/:roomId`

Query params:

- `?playerId=xxx` — required, from join response

On open:

1. Validate playerId exists in room
2. Register connection in room's `ConnectionRegistry`
3. Player is now fully connected

On message:

- `transport.notifyMessage(playerId, data)`

On close:

- Unregister from `ConnectionRegistry`
- `runtime.playerLeft(playerId)`
- Update `lastActivity` timestamp

### 2.5 HTTP Endpoints

**File**: `demo/server/src/index.ts`

- `GET /api/games` — list available games from registry
- `GET /api/games/:gameId/rooms` — list active rooms for a game
- `GET /api/games/:gameId/rooms/:roomId` — get room info (player count, config)
- `POST /api/games/:gameId/rooms/:roomId/join` — join/create room (see 2.3)

All endpoints typed with Eden for client consumption.

### Notes

- Updated `demo/server/package.json` with `@demo/games`, `tickframe`, and `@elysiajs/cors` dependencies
- Updated `demo/server/tsconfig.json` to use bundler module resolution and path mappings
- Added DOM lib to server tsconfig since games package contains render code with Canvas types
- RoomManager uses casts to `never` types for heterogeneous room storage (each game has different schema types)
- WebSocket handler validates player joined via HTTP before accepting connection
- Query params for config overrides use runtime type casting since Elysia's optional record type inference is complex

---

## Phase 3: Client Implementation

### Status: COMPLETE ✅

### 3.1 Install dependencies

Run in `demo/client`:

```bash
bun add @tanstack/react-router @tanstack/react-query zustand @elysiajs/eden
bun add -D tailwindcss @tailwindcss/vite
bun add @demo/games tickframe
```

### 3.2 Configure Tailwind

**File**: `demo/client/vite.config.ts`

Add Tailwind plugin.

**File**: `demo/client/src/index.css`

Add Tailwind directives:

```css
@import "tailwindcss";
```

### 3.3 Set up TanStack Router

**File**: `demo/client/src/main.tsx`

- Create router instance
- Wrap app with `RouterProvider` and `QueryClientProvider`

**File**: `demo/client/src/router.tsx`

Routes:

- `/` → Home (game list, room list, create room buttons)
- `/$gameId/$roomId` → Game page

### 3.4 API Client

**File**: `demo/client/src/api.ts`

Eden treaty client for type-safe API calls:

```typescript
import { treaty } from "@elysiajs/eden";
import type { App } from "@demo/server";

export const api = treaty<App>("localhost:3000");
```

### 3.5 Home Page

**File**: `demo/client/src/routes/home.tsx`

Simple UI:

- List of available games (from `/api/games` via Eden)
- For each game: list of active rooms
- "Join" button → navigates to `/:gameId/:roomId`
- "Create Room" button → generates random room ID, navigates to it

### 3.6 Game Page

**File**: `demo/client/src/routes/game.tsx`

1. Parse `gameId` and `roomId` from URL params
2. Parse config overrides from search params
3. Call join endpoint via TanStack Query mutation
4. Once joined, render `<GameCanvas>` with join info

### 3.7 Zustand Store

**File**: `demo/client/src/stores/gameStore.ts`

```typescript
interface GameStore {
  status: 'idle' | 'joining' | 'connecting' | 'connected' | 'disconnected' | 'error';
  playerId: string | null;
  error: string | null;
  rtt: number;

  setStatus: (status: ...) => void;
  setPlayerId: (id: string) => void;
  setRtt: (rtt: number) => void;
  reset: () => void;
}
```

### 3.8 Mouse Input Handler

**File**: `demo/client/src/hooks/useMouseInput.ts`

Robust mouse input tracking:

- Track mouse position relative to canvas
- Calculate aim angle from player position to mouse
- Handle pointer lock if desired (optional)
- Expose via ref or callback for use in `onInput`

Integration with tickframe:

- Use alongside `KeyboardState` from `tickframe/browser`
- Combine in `onInput` callback: keyboard for movement, mouse for aim

```typescript
function useMouseInput(canvasRef: RefObject<HTMLCanvasElement>) {
  const mousePos = useRef({ x: 0, y: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handleMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      mousePos.current = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top,
      };
    };

    canvas.addEventListener("mousemove", handleMouseMove);
    return () => canvas.removeEventListener("mousemove", handleMouseMove);
  }, [canvasRef]);

  return mousePos;
}
```

### 3.9 Game Session Hook

**File**: `demo/client/src/hooks/useGameSession.ts`

Custom hook that:

- Takes `gameId`, `roomId`, `playerId`, `config`, `options`, `canvasRef`
- Creates `KeyboardState` and mouse input tracking
- Manages `GameSession` lifecycle (connect on mount, disconnect on unmount)
- Updates Zustand store with connection state
- Calculates aim angle from player position + mouse position
- Returns session ref for imperative access if needed

### 3.10 GameCanvas Component

**File**: `demo/client/src/components/GameCanvas.tsx`

- Full-screen canvas with proper sizing
- Handles window resize
- Calls `useGameSession` hook
- Renders overlay container for future HUD

### 3.11 GameOverlay Component

**File**: `demo/client/src/components/GameOverlay.tsx`

Minimal HUD:

- Connection status indicator
- RTT display
- Player ID display

### Notes

### Implementation Notes

- Used plain `fetch` instead of Eden for API calls - simpler to debug and understand
- **Critical fix**: Elysia WebSocket sends `Uint8Array` as text by default. Must wrap in `Buffer.from(data)` to send as binary
- Vite requires explicit path aliases in `vite.config.ts` for monorepo workspace dependencies (`tickframe`, `tickframe/browser`, `@demo/games`)
- Also aliased `react` and `react-dom` to ensure single instance (prevents "Invalid hook call" errors in monorepo)
- React StrictMode causes double effect execution in development - expected behavior, causes duplicate WebSocket connections
- `ClientRuntime.getState()` returns current state (not `getInterpolatedState` which doesn't exist)
- Canvas DPR scaling requires `ctx.setTransform(1,0,0,1,0,0)` reset before applying scale to prevent cumulative scaling on resize

---

## Phase 4: Integration & Polish

### Status: COMPLETE ✅ (completed during Phase 3)

### 4.1 Join Flow

Complete flow:

1. Client navigates to `/:gameId/:roomId?tickRate=60&playerSpeed=10`
2. Game page calls `POST /api/games/:gameId/rooms/:roomId/join` with query params
3. Server creates room if needed (applying config overrides), or returns existing room's config
4. Server generates player ID, calls `runtime.playerJoined()`
5. Server returns `{ playerId, config, options, isNewRoom }`
6. Client opens WebSocket to `/ws/:gameId/:roomId?playerId=xxx`
7. Server registers connection, player is now fully connected
8. Binary tickframe traffic flows over WebSocket

### 4.2 Canvas Sizing

- Set canvas to window dimensions on mount and resize
- Handle `resize` event with debouncing
- Consider device pixel ratio for crisp rendering (optional for now)
- Game config arenaWidth/arenaHeight are fixed; rendering scales or clips as needed

### 4.3 Config Override Parsing

Parse URL search params in game page:

- `?tickRate=60` → runtime options override
- `?playerSpeed=10` → game config override

Pass to join endpoint as query params. Server only applies on room creation.

### 4.4 Error Handling

- Join failure → show error state, offer retry
- WebSocket connection failure → show error, offer retry
- Disconnect → update store, show reconnect option
- Invalid game/room → show message

### Implementation Notes

- All Phase 4 items were naturally completed during Phase 3 implementation
- Join flow works end-to-end: HTTP join → WebSocket connect → binary traffic
- Canvas sizing with DPR support implemented in GameCanvas
- Config override parsing implemented via URL query params
- Basic error handling in place (connection errors, join failures)
- RTT tracking placeholder added - tickframe doesn't expose RTT from transport yet (TODO for tickframe itself)

---

## File Structure Summary

```
demo/
├── package.json                    # Workspace root
├── IMPLEMENTATION.md               # This file
│
├── games/
│   ├── package.json                # @demo/games package
│   ├── index.ts                    # Game registry
│   └── arena/                      # Arena game (existing)
│       ├── index.ts
│       ├── schema.ts
│       ├── config.ts
│       ├── init.ts
│       ├── tick.ts
│       ├── players.ts
│       └── render.ts
│
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts                # Elysia app, HTTP routes, exports App type
│       ├── rooms.ts                # RoomManager
│       └── ws.ts                   # WebSocket handlers
│
└── client/
    ├── package.json
    ├── vite.config.ts
    ├── tsconfig.json
    ├── tsconfig.app.json
    ├── index.html
    └── src/
        ├── main.tsx                # App entry, providers
        ├── router.tsx              # Route definitions
        ├── api.ts                  # Plain fetch API client (simpler than Eden)
        ├── index.css               # Tailwind
        ├── routes/
        │   ├── home.tsx            # Game/room list
        │   └── game.tsx            # Game page
        ├── components/
        │   ├── GameCanvas.tsx      # Canvas + session
        │   └── GameOverlay.tsx     # HUD placeholder
        ├── stores/
        │   └── gameStore.ts        # Zustand store
        └── hooks/
            ├── useGameSession.ts   # Session lifecycle hook
            └── useMouseInput.ts    # Mouse position tracking
```

---

## Implementation Order

1. **Phase 1**: Monorepo setup, games registry
2. **Phase 2**: Server (rooms, HTTP endpoints, WebSocket)
3. **Phase 3**: Client (routing, canvas, connection, input)
4. **Phase 4**: Integration, polish

---

## Completion Checklist

- [x] Phase 1: Monorepo & Games Registry
  - [x] 1.1 Workspace root package.json
  - [x] 1.2 Games package.json
  - [x] 1.3 Games registry index.ts
- [x] Phase 2: Server
  - [x] 2.1 Server dependencies
  - [x] 2.2 Room manager
  - [x] 2.3 HTTP join endpoint
  - [x] 2.4 WebSocket handler
  - [x] 2.5 HTTP endpoints (list games, rooms)
- [x] Phase 3: Client
  - [x] 3.1 Install dependencies
  - [x] 3.2 Configure Tailwind
  - [x] 3.3 TanStack Router setup
  - [x] 3.4 API client (plain fetch instead of Eden - simpler)
  - [x] 3.5 Home page
  - [x] 3.6 Game page
  - [x] 3.7 Zustand store
  - [x] 3.8 Mouse input hook
  - [x] 3.9 Game session hook
  - [x] 3.10 GameCanvas component
  - [x] 3.11 GameOverlay component
- [x] Phase 4: Integration
  - [x] 4.1 Join flow end-to-end
  - [x] 4.2 Canvas sizing
  - [x] 4.3 Config override parsing
  - [x] 4.4 Error handling

---

## Key Learnings & Gotchas

### Elysia/Bun WebSocket Binary Transmission

**Problem**: Elysia's `ws.send(Uint8Array)` sends data as text, not binary. The client receives string messages which are ignored by tickframe's transport (expects ArrayBuffer).

**Solution**: Wrap in Buffer:

```typescript
ws.send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
```

### Vite Monorepo Path Aliases

Vite doesn't automatically resolve workspace packages. Must add explicit aliases in `vite.config.ts`:

```typescript
resolve: {
  alias: {
    "tickframe": path.resolve(__dirname, "../../tickframe/index.ts"),
    "tickframe/browser": path.resolve(__dirname, "../../tickframe/browser/index.ts"),
    "@demo/games": path.resolve(__dirname, "../games/index.ts"),
    "react": path.resolve(__dirname, "node_modules/react"),
    "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
  },
}
```

The React/React-DOM aliases prevent "Invalid hook call" errors from duplicate React instances.

### Canvas DPR Scaling

When scaling canvas for device pixel ratio, reset transform before each scale:

```typescript
ctx.setTransform(1, 0, 0, 1, 0, 0); // Reset
ctx.scale(dpr, dpr);
```

Otherwise scaling accumulates on window resize.

### React StrictMode Double Effects

In development, StrictMode runs effects twice. This causes:

- Two HTTP join requests (two player IDs created)
- Two WebSocket connections
- Duplicate log messages

This is expected and doesn't affect production builds.

### tickframe RTT Not Exposed

The `TickSynchronizer` tracks RTT internally but it's not exposed through the browser transport or GameSession. RTT display in the demo is a placeholder (always 0).

### Workspace Dependencies

For games package to use tickframe from parent workspace:

```json
"dependencies": {
  "tickframe": "link:../.."
}
```

For server/client to use games:

```json
"dependencies": {
  "@demo/games": "workspace:*"
}
```
