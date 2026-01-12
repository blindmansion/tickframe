# `renderOnly` runtime handling: current issues and planned fixes

## Goal / invariants

`renderOnly()` fields exist to let developers attach purely client-side render state (procedural animation, client-only physics/IK, blend weights, etc.) directly onto entities in the schema, while keeping that state **divorced from simulation**.

Assuming developer code type-checks, we want these invariants:

- **Visibility/mutability**:
  - `tick()` and `applyInput()` must not be able to read/write `renderOnly` fields (enforced by `TickView` / `ApplyInputView`).
  - `render()` can read everything except `secret`, and can mutate only `renderOnly` fields (enforced by `RenderView`).
- **No resimulation involvement**:
  - `renderOnly` fields must **not** be part of reconciliation/resimulation/rollback. They should never be “corrected” by server state.
- **Frame-continuity**:
  - `renderOnly` fields must evolve **strictly by render frames** (in order), and must **persist across frames**.
  - Deleting objects (due to authoritative state changes) is fine; their render state can disappear with them.
- **No network sync**:
  - `renderOnly` should not be serialized in `STATE`/`INPUT` traffic (it is meaningless server-side and wastes bandwidth).

## Where the current implementation falls short

Even if developer code has no type errors, the framework currently performs runtime operations that “see” the raw object shape and therefore touch `renderOnly` unintentionally.

### 1) `renderOnly` is currently serialized over the network

`Schema.encode()` iterates every field and encodes it. There’s no tag-based exclusion at runtime, so `renderOnly` ends up in server → client `STATE` snapshots (wasted bandwidth, and the server value is stale/meaningless).

### 2) Reconciliation overwrites client `renderOnly` with server values

Reconciliation uses server state as the base for resimulation. Today it walks the full schema and rebuilds objects from the server payload, which includes `renderOnly`.

Net effect: whenever we reconcile, we can destroy accumulated render state and replace it with stale server values.

### 3) `restoreNonOwned()` overwrites `renderOnly` every tick for non-owned objects

The client runs `restoreNonOwned()` after each local `doTick()` and after reconciliation resimulation. That walk currently touches all fields and may copy from server state into the client state — including `renderOnly`.

Net effect: render state can be reset repeatedly even without a reconciliation event.

### 4) Rendering interpolation currently includes `renderOnly`

`doRender()` interpolates using the schema, and the interpolation walk currently traverses all fields. That means `renderOnly` is “interpolated” too, even though it’s not a simulation-time quantity and should be continuous over frames, not ticks.

### 5) The render function’s `renderOnly` mutations do not persist

`doRender()` currently passes a freshly-created interpolated object (`renderState`) into the user’s `render()` callback. If the developer mutates `renderOnly` fields there, those mutations apply to the temporary `renderState`, not to `currState`/`prevState`, so the changes are lost after the frame.

This breaks the core intended use case: “render state proceeds continuously frame-to-frame.”

## Planned fixes (runtime behavior)

These fixes are intended to make the invariants true at runtime (not just in types), without making `renderOnly` part of simulation/resimulation.

### A) Exclude `renderOnly` from network serialization

- **Server `STATE` encoding**: do not encode `renderOnly` fields.
- **Client `STATE` decoding**: do not decode/require `renderOnly` fields.

Result: render state never crosses the wire; server snapshots contain only simulation-relevant state.

### B) Preserve `renderOnly` through reconciliation / rollback

During reconciliation, the base state should come from the server for simulation fields, but `renderOnly` should be sourced from the client’s currently-accumulated render state.

Implementation approach (kept simple for now):

- Add a dedicated “copy renderOnly fields” walk:
  - Save the old renderOnly subtree(s) from the client state before reconciliation.
  - After reconciliation/resimulation produces the new `currState`, copy `renderOnly` values back into it.

**Optimization note (future)**: it should be possible to combine this with the existing `restoreNonOwned()` walk during reconciliation into a single tagged traversal, but we’re intentionally keeping it separate for clarity.

### C) Make `restoreNonOwned()` skip `renderOnly`

`restoreNonOwned()` should ignore `renderOnly` fields entirely (for both owned and non-owned contexts). It should never “restore” render-only data from server state.

### D) Exclude `renderOnly` from tick-to-tick interpolation

For the tick interpolation used by `doRender(alpha)`:

- For `renderOnly` fields, do **not** interpolate between `prevState` and `currState`.
- Instead, pass them through (typically from the most recent canonical holder of render state; see E).

This prevents “tick interpolation” from fighting frame-based render state.

### E) Persist render mutations back to the canonical state

After calling the user’s `render()` callback, copy any `renderOnly` mutations from the render view back into the canonical state storage (typically `currState`).

This is what ensures frame-continuity:

- Frame N mutates renderOnly → values are retained
- Frame N+1 starts from the updated renderOnly values

## Non-goals / boundaries

- We still allow deletion of entities/containers due to authoritative simulation state changes; render state for deleted entities disappears (acceptable).
- We are not (yet) addressing “non-owned interpolation” of simulation state; that is a separate TODO item and orthogonal to `renderOnly` correctness.
