# Tickframe TODO

## 1. Necessary for Functionality

- [ ] **Eager input forwarding** - Server broadcasts inputs to all clients immediately, so clients can predict other players more accurately
- [ ] **Non-owned interpolation** - Currently non-owned objects snap to server state. Should interpolate smoothly between server snapshots (time-based, not tick-based)
- [ ] **ApplyInputView** - TypeScript view that makes only `clientAuth` fields mutable (currently planned in docs but not implemented)

## 2. Type System Improvements

- [ ] **Implement ApplyInputView** - Enforce at compile time: `clientAuth` = mutable, everything else = readonly in `applyInput()`
- [ ] **Validate clientAuth placement** - Ensure `clientAuth()` is only used inside `predict()` contexts (runtime or compile-time check)
- [ ] **RenderView mutability** - Implement `renderOnly()` fields that are only mutable in render function
  - **Perf note (optional future optimization)**: once `renderOnly` has full runtime support, we could unify “restore non-owned state” + “preserve renderOnly fields” into a single schema walk during reconciliation to avoid multiple passes.

## 3. Schema Customization

- [ ] **Correction smoothing** - `correct({ strength: 0.5 })` or similar - how aggressively to snap vs blend toward server state
- [ ] **Per-field extrapolation** - Already have `.interpolate(fn)`, could add `.extrapolate(fn)` for overshooting predictions
- [ ] **Ownership callbacks** - `onOwnershipChange` hooks for when objects transfer between players

## 4. Performance/Bandwidth Optimizations

- [ ] **Delta compression** - Only send changed fields in STATE messages
- [ ] **Input batching** - Combine multiple inputs into one message
- [ ] **Smart resimulation** - Only run tick on owned subtrees (skip non-owned entirely)
- [ ] **State buffer pruning** - Expire old states based on confirmed server ticks
- [ ] **Partial state updates** - Send only relevant state to each client (area of interest)

---

## Recommended Next Steps

1. **Eager input forwarding** - Biggest impact on feel for other players
2. **ApplyInputView** - Catches developer errors at compile time
3. **Non-owned interpolation** - Smoother visuals for remote players
