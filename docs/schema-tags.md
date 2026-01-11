# Schema Tag System

The schema system provides type-safe binary serialization with **field-level tags** that control visibility, mutability, and netcode behavior across different execution contexts (server tick, client prediction, rendering).

## Overview

A single schema definition generates **three typed views** of the same state:

| View | Context | Mutable Fields | Excluded Fields |
|------|---------|----------------|-----------------|
| `TickView` | Server simulation | All except `clientAuth` | `secret`, `renderOnly` |
| `ApplyInputView` | Client prediction | Only `clientAuth` | `secret`, `renderOnly` |
| `RenderView` | Render loop | Only `renderOnly` | `secret` |

```typescript
import { schema, number, TickView, ApplyInputView, RenderView } from 'tickframe/schema';

const playerSchema = schema({
  x: number().interpolate(lerp),         // Custom interpolation function
  y: number().interpolate(lerp),
  lookAngle: number().clientAuth(),      // Client-authoritative
  animFrame: number().renderOnly(),      // Render-only
  respawnTimer: number().secret(),       // Server-only secret
});

type PlayerTick = TickView<typeof playerSchema>;
// { x: number; y: number; readonly lookAngle: number }
// - x, y: mutable (server controls)
// - lookAngle: readonly (client controls)
// - animFrame, respawnTimer: excluded
```

## Field Tags

### `clientAuth()`
Marks a field as **client-authoritative**. The client owns this value and the server cannot modify it during tick.

- **TickView**: Readonly (server cannot modify)
- **ApplyInputView**: Mutable (client can modify via input)
- **RenderView**: Readonly

```typescript
const playerSchema = schema({
  x: number().clientAuth(),  // Client controls position
  y: number().clientAuth(),
});
```

### `secret()`
Marks a field as **server-secret**. Never synced to clients.

- **TickView**: Visible and mutable
- **ApplyInputView**: Excluded (not visible)
- **RenderView**: Excluded (not visible)

```typescript
const playerSchema = schema({
  health: number(),
  respawnTimer: number().secret(),  // Never sent to client
});
```

### `renderOnly()`
Marks a field as **render-only**. Local animation/visual state, not synced.

- **TickView**: Excluded (not visible)
- **ApplyInputView**: Excluded (not visible)
- **RenderView**: Visible and mutable

```typescript
const playerSchema = schema({
  animFrame: number().renderOnly(),  // Local animation state
});
```

### `.interpolate(fn)`
Provides a **custom interpolation function** for smooth updates. Interpolation is the default behavior for non-owned state, but this method lets you customize *how* values are interpolated.

```typescript
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

const playerSchema = schema({
  x: number().interpolate(lerp),  // Custom interpolation
  y: number().interpolate(lerp),
});
```

Note: This is a configuration method, not a tag. All synced, non-owned state is interpolated by default.

## Ownership Tags

Ownership determines which player "owns" a piece of state for prediction purposes. **Ownership implies prediction**: the owning player's client predicts the object, while other players interpolate toward server state.

### `ownerId()`
A field that holds the player ID of the owner. Marks the containing object as owned.

```typescript
import { schema, number, ownerId } from 'tickframe';

const projectileSchema = schema({
  ownerId: ownerId(),  // This projectile is owned by this player
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
});
```

The runtime uses the `ownerId` value to determine:
- **Owner's client**: Predicts this projectile (runs local simulation)
- **Other clients**: Interpolate toward server state

### `ownerKeyed()`
Marks a Map as having player IDs as keys. Each entry is owned by its key.

```typescript
const gameSchema = schema({
  players: map(playerSchema).ownerKeyed(),  // Keys ARE player IDs
});

// Runtime knows: players.get("player-1") is owned by "player-1"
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
  players: map(playerSchema).ownerKeyed(),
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
  map,
  ownerId,
  lerp,
  lerpAngle,
} from 'tickframe';

// Player schema - stored in ownerKeyed map
const playerSchema = schema({
  // Input-driven fields (client-authoritative)
  x: number().interpolate(lerp).clientAuth(),
  y: number().interpolate(lerp).clientAuth(),
  angle: number().interpolate(lerpAngle).clientAuth(),

  // Server-authoritative fields
  health: number(),
  score: number(),
  alive: boolean(),
});

// Projectile schema - ownership via ownerId field
const projectileSchema = schema({
  ownerId: ownerId(),  // Marks ownership
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
  vx: number(),
  vy: number(),
});

// Game state
const gameSchema = schema({
  players: map(playerSchema).ownerKeyed(),  // Keys are player IDs
  projectiles: map(projectileSchema),        // Ownership via ownerId field
  arenaWidth: number(),
  arenaHeight: number(),
});
```

## Runtime Behavior

The ownership tags provide information to the runtime for reconciliation:

### Client Runtime Reconciliation

When the client receives server state:

1. **Query ownership** for each piece of state
2. **For owned objects** (my state):
   - Compare server state with local predicted state
   - If mismatch, resimulate from last confirmed tick
   - Keep local prediction ahead of server
3. **For unowned objects** (other players/entities):
   - Interpolate smoothly toward server state
   - Use `interpolate()` functions on fields

### Tag Runtime Queries

The schema provides runtime methods for querying tags:

```typescript
// Get all fields with a specific tag
const clientAuthFields = playerSchema.getFieldsByTag('clientAuth');
// ["angle", "x", "y"]

// Get tags for a specific field
const xTags = playerSchema.getFieldTags('x');
// { clientAuth: true }

// Check for ownership markers (for runtime use)
const hasOwner = field._tags.isOwnerId === true;
const isOwnerKeyed = mapField._tags.ownerKeyed === true;
```

## Typed References

### `id(schema)`
A branded string type referencing an entity in a Map:

```typescript
const projectileSchema = schema({
  ownerId: id(playerSchema),  // Typed reference to a player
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
  ownerIdx: idx(playerSchema),  // Index into players array
});
```

Note: Array indices can become stale. Prefer `id()` with Maps for stable references.

## Future: Customizing Netcode Behavior

The ownership system determines *what* gets predicted, but games may need control over *how* prediction and synchronization behave. Two distinct concerns:

### Reconciliation (Owned Objects)

When server state differs from local prediction, how should we correct?

| Strategy | Behavior | Use Case |
|----------|----------|----------|
| `resimulate` | Roll back to server state, replay inputs | Accurate but can stutter |
| `blend` | Interpolate from predicted to server over N frames | Smooth but less accurate |
| `snap` | Immediately jump to server state | Fast-paced, responsive |

Possible API:
```typescript
const projectileSchema = schema({
  ownerId: ownerId(),
  x: number().interpolate(lerp),
  y: number().interpolate(lerp),
}).reconcile({
  strategy: 'blend',
  blendFrames: 3,
  threshold: 0.5,  // Ignore small drifts
});
```

### Interpolation (Non-Owned Objects)

For objects you don't own, there's nothing to "reconcile" - you're just displaying server state. But you may want to customize the display behavior:

| Option | Purpose |
|--------|---------|
| `bufferMs` | How far behind realtime to stay (jitter buffer) |
| `extrapolate` | Predict forward if packets are delayed |
| `maxExtrapolateMs` | Limit on extrapolation |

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

**Key distinction**: Reconciliation handles *corrections to local predictions*. Sync/interpolation handles *displaying received server state*. These are separate concerns that apply to different object types.

## Summary

| Tag | Purpose | TickView | ApplyInputView | RenderView |
|-----|---------|----------|----------------|------------|
| (none) | Normal field | mutable | readonly | readonly |
| `clientAuth()` | Client owns | readonly | **mutable** | readonly |
| `secret()` | Server-only | mutable | *excluded* | *excluded* |
| `renderOnly()` | Local render | *excluded* | *excluded* | **mutable** |
| `ownerId()` | Marks ownership | (runtime use) | (runtime use) | (runtime use) |
| `ownerKeyed()` | Map keys = owners | (runtime use) | (runtime use) | (runtime use) |

**Key principle**: Ownership implies prediction. Use `ownerId()` on objects with explicit owners, and `ownerKeyed()` on maps where keys are player IDs.
