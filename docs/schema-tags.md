# Schema Tag System

The schema system provides type-safe binary serialization with **field-level tags** that control visibility, mutability, and netcode behavior across different execution contexts (server tick, client prediction, rendering).

## Overview

A single schema definition generates **three typed views** of the same state:

| View             | Context           | Mutable Fields          | Excluded Fields        |
| ---------------- | ----------------- | ----------------------- | ---------------------- |
| `TickView`       | Server simulation | All except `clientAuth` | `secret`, `renderOnly` |
| `ApplyInputView` | Client prediction | Only `clientAuth`       | `secret`, `renderOnly` |
| `RenderView`     | Render loop       | Only `renderOnly`       | `secret`               |

```typescript
import {
  schema,
  number,
  TickView,
  ApplyInputView,
  RenderView,
} from "tickframe/schema";

const playerSchema = schema({
  x: number().interpolate(lerp), // Custom interpolation function
  y: number().interpolate(lerp),
  lookAngle: number().clientAuth(), // Client-authoritative
  animFrame: number().renderOnly(), // Render-only
  respawnTimer: number().secret(), // Server-only secret
});

type PlayerTick = TickView<typeof playerSchema>;
// { x: number; y: number; readonly lookAngle: number }
// - x, y: mutable (server controls)
// - lookAngle: readonly (client controls)
// - animFrame, respawnTimer: excluded
```

## Field Tags

### `clientAuth()`

Marks a field as **client-authoritative**. The client owns this value and the server cannot modify it during tick. This is a **compile-time constraint** enforced via TypeScript - the server's `TickFn` cannot write to this field.

- **TickView**: Readonly (server cannot modify)
- **ApplyInputView**: Mutable (client can modify via input)
- **RenderView**: Readonly

```typescript
const playerSchema = schema({
  lookAngle: number().clientAuth(), // Only player input can change this
});
```

**Note:** `clientAuth` does not affect runtime reconciliation. When the client receives server state, all fields use server values as the base for resimulation. The `applyInput` function then restores clientAuth values by replaying local inputs.

### `secret()`

Marks a field as **server-secret**. Never synced to clients.

- **TickView**: Visible and mutable
- **ApplyInputView**: Excluded (not visible)
- **RenderView**: Excluded (not visible)

```typescript
const playerSchema = schema({
  health: number(),
  respawnTimer: number().secret(), // Never sent to client
});
```

### `renderOnly()`

Marks a field as **render-only**. Local animation/visual state, not synced.

- **TickView**: Excluded (not visible)
- **ApplyInputView**: Excluded (not visible)
- **RenderView**: Visible and mutable

```typescript
const playerSchema = schema({
  animFrame: number().renderOnly(), // Local animation state
});
```

### `.interpolate(fn)`

Provides a **custom interpolation function** for smooth updates. Interpolation is the default behavior for non-owned state, but this method lets you customize _how_ values are interpolated.

```typescript
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const playerSchema = schema({
  x: number().interpolate(lerp), // Custom interpolation
  y: number().interpolate(lerp),
});
```

Note: This is a configuration method, not a tag. All synced, non-owned state is interpolated by default.

## Ownership and Prediction

Ownership determines which player "owns" a piece of state for prediction purposes. **Ownership implies prediction**: the owning player's client predicts the entire object, while other players interpolate toward server state.

### Key Principle: Ownership Cascades

When you mark a container as predicted, **everything inside it is predicted** for the owner. This is intentional - if you own a player object, you predict all of its state (position, velocity, inventory, etc.).

### `.predict('field')` on Schema

Marks a schema as owned by the player whose ID is in the specified field.

```typescript
import { schema, number, string } from "tickframe";

const projectileSchema = schema({
  ownerId: string(), // Owner player ID
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
}).predict("ownerId");
```

The runtime uses the `ownerId` value to determine:

- **Owner's client**: Predicts this projectile (runs local simulation)
- **Other clients**: Interpolate toward server state

### `.predict()` on Map (keys are owner IDs)

When map keys ARE player IDs, call `.predict()` with no arguments.

```typescript
const gameSchema = schema({
  players: map(playerSchema).predict(), // Keys are player IDs
});

// Runtime knows: players.get("player-1") is owned by "player-1"
```

### `.predict('field')` on Map (values have owner field)

When map values contain an owner ID field, specify the field name.

```typescript
const projectileSchema = schema({
  ownerId: string(),
  x: number(),
});

const gameSchema = schema({
  projectiles: map(projectileSchema).predict("ownerId"),
});
```

### `.predict('field')` on Array

Arrays can also have predicted items when items contain an owner ID field.

```typescript
const projectileSchema = schema({
  ownerId: string(),
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
});

const gameSchema = schema({
  projectiles: array(projectileSchema).predict("ownerId"),
});
```

## Ownership Cascading

Ownership cascades to all nested/embedded data:

```typescript
const inventorySchema = schema({
  items: array(itemSchema),
  gold: number(),
});

const playerSchema = schema({
  position: nested(positionSchema),
  inventory: nested(inventorySchema),
});

const gameSchema = schema({
  players: map(playerSchema).predict(),
});
```

If `players.get("alice")` is owned by "alice", then:

- `player.position` → owned by alice
- `player.inventory` → owned by alice
- `player.inventory.items` → owned by alice

## Complete Example

```typescript
import {
  schema,
  number,
  boolean,
  string,
  map,
  lerp,
  lerpAngle,
} from "tickframe";

// Player schema - stored in predict() map (keys are player IDs)
const playerSchema = schema({
  // Position - predicted by owner, server-authoritative
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),

  // Look angle - client-authoritative (server can't modify in tick)
  angle: number().interpolate(lerpAngle).clientAuth(),

  // Server-authoritative fields
  health: number(),
  score: number(),
  alive: boolean(),
});

// Projectile schema - ownership via .predict('ownerId')
const projectileSchema = schema({
  ownerId: string(), // Owner player ID
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
}).predict("ownerId");

// Game state
const gameSchema = schema({
  players: map(playerSchema).predict(), // Keys are player IDs
  projectiles: map(projectileSchema), // Ownership via schema's .predict()
  arenaWidth: number(),
  arenaHeight: number(),
});
```

## Runtime Behavior

### Reconciliation and Resimulation

When the client receives server state:

1. **Use server state as base** - All fields (including clientAuth) come from server
2. **Resimulate from server tick to current tick** - Apply all local inputs
3. **clientAuth fields are restored** - Because `applyInput` sets them when replaying inputs

This is simpler than trying to merge server and local state field-by-field. The server state is always the authoritative base, and resimulation naturally restores the client's predicted values.

### Non-Owned Objects

For objects you don't own, there's no prediction or resimulation:

- Accept server state directly
- Interpolate smoothly between received states using `interpolate()` functions

### Runtime Queries

The schema provides runtime properties for querying prediction:

```typescript
// Check prediction on a schema
const hasPrediction = projectileSchema._predictField === "ownerId";

// Check prediction on a map
const keysAreOwners = playersMap._predictKeys === true;
const valueOwnerField = projectilesMap._predictField; // 'ownerId' or undefined

// Check prediction on an array
const itemOwnerField = projectilesArray._predictField; // 'ownerId' or undefined
```

## Typed References

### `id(schema)`

A branded string type referencing an entity in a Map:

```typescript
const projectileSchema = schema({
  ownerId: id(playerSchema), // Typed reference to a player
  x: number(),
  y: number(),
});

// TypeScript knows: projectile.ownerId references a Player
const owner = state.players.get(projectile.ownerId);
```

### `idx(schema)`

A branded number type referencing an entity in an Array:

```typescript
const projectileSchema = schema({
  ownerIdx: idx(playerSchema), // Index into players array
});
```

Note: Array indices can become stale. Prefer `id()` with Maps for stable references.

## Future Work

### ApplyInputView Mutability (Planned)

Currently `ApplyInputView` only allows mutating `clientAuth` fields. However, for prediction to work correctly, **all fields in owned objects should be mutable** during `applyInput`.

The planned change:

- **Current**: Only `clientAuth` fields mutable in `ApplyInputView`
- **Planned**: All fields mutable within owned context

This would require the view type to know about ownership context, which is challenging in pure TypeScript types. Possible approaches:

1. Add a `PredictView` that makes all fields mutable (used in owned context)
2. Use type assertions in the interim (document that all fields are mutable in prediction)
3. Use runtime validation instead of compile-time for prediction mutability

### Customizing Netcode Behavior

Games may need control over _how_ prediction and synchronization behave.

#### Reconciliation (Owned Objects)

When server state differs from local prediction, how should we correct?

| Strategy     | Behavior                                           | Use Case                 |
| ------------ | -------------------------------------------------- | ------------------------ |
| `resimulate` | Roll back to server state, replay inputs           | Accurate but can stutter |
| `blend`      | Interpolate from predicted to server over N frames | Smooth but less accurate |
| `snap`       | Immediately jump to server state                   | Fast-paced, responsive   |

Possible API:

```typescript
const projectileSchema = schema({
  ownerId: string(),
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
})
  .predict("ownerId")
  .reconcile({
    strategy: "blend",
    blendFrames: 3,
    threshold: 0.5, // Ignore small drifts
  });
```

#### Interpolation (Non-Owned Objects)

For objects you don't own, customize the display behavior:

| Option             | Purpose                                         |
| ------------------ | ----------------------------------------------- |
| `bufferMs`         | How far behind realtime to stay (jitter buffer) |
| `extrapolate`      | Predict forward if packets are delayed          |
| `maxExtrapolateMs` | Limit on extrapolation                          |

Possible API:

```typescript
const enemySchema = schema({
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
}).sync({
  bufferMs: 100,
  extrapolate: true,
  maxExtrapolateMs: 200,
});
```

**Key distinction**: Reconciliation handles _corrections to local predictions_. Sync/interpolation handles _displaying received server state_. These are separate concerns that apply to different object types.

## Summary

| Tag/Method          | Purpose             | TickView   | ApplyInputView | RenderView  |
| ------------------- | ------------------- | ---------- | -------------- | ----------- |
| (none)              | Normal field        | mutable    | readonly       | readonly    |
| `clientAuth()`      | Server can't modify | readonly   | **mutable**    | readonly    |
| `secret()`          | Server-only         | mutable    | _excluded_     | _excluded_  |
| `renderOnly()`      | Local render        | _excluded_ | _excluded_     | **mutable** |
| `.predict('field')` | Marks ownership     | (runtime)  | (runtime)      | (runtime)   |
| `.predict()` on map | Keys = owners       | (runtime)  | (runtime)      | (runtime)   |

**Key principles**:

1. Ownership (`.predict()`) implies prediction - everything inside is predicted for the owner
2. `clientAuth()` is a compile-time constraint - server's tick function can't modify it
3. Reconciliation uses server state as base - resimulation restores predicted values
4. `clientAuth` should only be used within owned contexts
