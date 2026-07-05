# Tickframe

TypeScript library for real-time multiplayer games: authoritative server, client-side prediction, server reconciliation, deterministic simulation. Shipped as raw TS (no build step); consumers import source directly via the `exports` map in `package.json`.

- **Runtime**: Bun (primary), Node compatible
- **Testing**: `bun:test` (runtime) + Vitest `--typecheck` (type-level) + fast-check (property-based)
- **Demo stack**: React 19 + Vite + Tailwind + Elysia (Bun workspace monorepo)

## Repo Layout

```
tickframe/            # the library
├── schema/           # binary (de)serialization, typed views, ownership tags
├── runtime/          # ClientRuntime, ServerRuntime, defineGame, factory
├── simulation/       # reconciliation, resimulation, interpolation, snapshots
├── network/          # message framing, transport interfaces, tick sync
├── buffers/          # StateBuffer (rollback history), InputBuffer (per-player)
├── clock/            # Clock abstraction + ManualClock (tests)
├── browser/          # WS transport, rAF loop, input, connectToGame
├── server/           # WS transport, ServerLoop, connection registry
├── testing/          # harness, divergence/smoothness/scenario helpers
└── index.ts          # barrel export (public API surface)

tests/                # unit/ integration/ types/ fixtures/
demo/                 # full-stack example (games/, server/, client/)
docs/                 # schema-tags.md, IMPLEMENTATION.md, testing.md
```

Entry points worth reading first: `tickframe/index.ts` (public API), `tickframe/runtime/types.ts` (`defineGame` + all callback contracts), `docs/schema-tags.md` (the schema/ownership model).

## Commands

```bash
bun test                                   # all runtime tests
bun test tests/unit/buffers.test.ts        # single file
bun test --grep "StateBuffer"              # by name
bun test:types                             # Vitest type-level tests (tests/types/*.test-d.ts)

cd demo && bun install && bun run dev      # client (:5173) + server (:3000)
cd demo/client && bun run lint             # lint (client only)
```

## Core Concepts (needed to work here)

**One schema, three views.** A schema definition (`tickframe/schema/`) generates `TickView` (server sim), `ApplyInputView` (client input), and `RenderView` (render loop). Field tags control netcode:
- `clientAuth()` — client owns the value; server `tick` can't write it
- `secret()` — server-only, never synced
- `renderOnly()` — local visual state, never synced, frame-driven
- `.interpolate(fn)` — smoothing for non-owned state (`lerp`, `lerpAngle`)
- `.predict()` / `.predict('ownerField')` — ownership; owner predicts, others interpolate. Cascades into nested data.

**Game definition.** `defineGame({ schema, inputSchema, createInitialState, applyInput, tick, render, onJoin, onLeave, transformInput? })`. `toServerDefinition` / `toClientDefinition` split it so the client never ships server-only code.

**Server loop** (`runtime/server.ts`): per `doTick()` — process buffered joins/leaves (sorted for determinism), gather inputs (sorted by playerId), `applyInput` then `tick`, validate, broadcast encoded state.

**Client loop** (`runtime/client.ts`): initializes from the first server STATE (enables mid-game join). `doTick()` predicts locally; when a past-tick server state arrives, `reconcileAndResimulate` rolls back to server state and replays buffered local inputs. `doRender(alpha)` interpolates owned objects between predicted states and non-owned objects between server snapshots (delayed ~`interpolationDelay` ms).

## Invariants

- **Determinism**: server and client must run identical simulation logic at the same tick rate. Anything that affects state must be deterministic and ordered (inputs/joins/leaves are sorted).
- **Validate at boundaries**: decoded network messages and produced states are asserted against the schema.
- **Respect view mutability**: only mutate `clientAuth` in `applyInput`, non-`clientAuth` in `tick`, `renderOnly` in `render`. The types enforce this—don't cast around it.
- **`renderOnly` is client-local**: never derive it from server state; it's preserved across reconciliation.
- The demo has no tests and is intentionally minimal—it exists to exercise the library.
