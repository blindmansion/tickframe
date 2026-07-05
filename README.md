# Tickframe

An experimental TypeScript library for real-time multiplayer games. It tries to handle the hard parts of netcode: client-side prediction, server reconciliation, interpolation, and state serialization, so you only write your game's simulation logic and a typed schema.

You define a game once with a schema and a few functions (`tick`, `applyInput`, `render`). The runtime runs that same logic on the authoritative server and on clients, which predict locally and reconcile against the server.

## Usage

```typescript
import { defineGame, schema, number, map, lerp } from "tickframe";

const game = defineGame({
  schema: schema({
    players: map(schema({
      x: number().interpolate(lerp),
      y: number().interpolate(lerp),
    })).predict(), // map keys are owner player IDs
  }),
  inputSchema: /* ... */,
  createInitialState: (config) => ({ players: new Map() }),
  applyInput(playerId, input, state, config) { /* client-authoritative */ },
  tick(tick, state, config) { /* server-authoritative simulation */ },
  render(playerId, state, ctx, config) { /* draw interpolated state */ },
  onJoin(playerId, state, config) {},
  onLeave(playerId, state, config) {},
});
```

Runtimes are created with `createServerRuntime` / `createClientRuntime`, wired to a transport (WebSocket adapters live in `tickframe/server` and `tickframe/browser`). See `tickframe/index.ts` for the full API.

## Layout

- `tickframe/` — the library
- `demo/` — a full-stack example (Elysia server + React client)
- `docs/schema-tags.md` — the schema, view, and ownership model
- `AGENTS.md` — repo layout and core concepts

## Running

```bash
bun test                              # library tests
cd demo && bun install && bun run dev # demo client + server
```

