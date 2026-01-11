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
  x: number().interpolated(),           // Server-authoritative, interpolated
  y: number().interpolated(),
  health: number(),
  lookAngle: number().clientAuth(),     // Client-authoritative
  animFrame: number().renderOnly(),     // Render-only state
  spawnSeed: number().secret(),         // Server-only, never synced
});

type PlayerTick = TickView<typeof playerSchema>;
// { x: number; y: number; health: number; readonly lookAngle: number }

type PlayerInput = ApplyInputView<typeof playerSchema>;
// { readonly x: number; readonly y: number; readonly health: number; lookAngle: number }

type PlayerRender = RenderView<typeof playerSchema>;
// { readonly x: number; readonly y: number; readonly health: number; 
//   readonly lookAngle: number; animFrame: number }
```

## Typed References: `id()` and `idx()`

For referencing entities in collections, use typed reference fields:

### `id(schema)` - String ID for Map-based storage

Creates a string field that references an entity in a `Map<string, Entity>`:

```typescript
const playerSchema = schema({ x: number(), y: number() });

const projectileSchema = schema({
  ownerId: id(playerSchema),  // Id<Player> - string reference
  x: number(),
  y: number(),
});

// Usage:
const owner = state.players.get(projectile.ownerId);
// TypeScript knows: projectile.ownerId is Id<Player>
```

### `idx(schema)` - Numeric index for Array-based storage

Creates a number field that references an entity in an `Array<Entity>`:

```typescript
const playerSchema = schema({ x: number(), y: number() });

const projectileSchema = schema({
  ownerIdx: idx(playerSchema),  // Idx<Player> - number index
  x: number(),
  y: number(),
});

// Usage:
const owner = state.players[projectile.ownerIdx];
// TypeScript knows: projectile.ownerIdx is Idx<Player>
```

**Note**: Array indices can become stale if items are deleted or reordered. Consider using `id()` with Map storage for more stable references.

## Available Tags

### `clientAuth()`

Marks a field as **client-authoritative**. The owning client controls this value; the server cannot modify it during tick.

- **TickView**: Readonly (server can read but not write)
- **ApplyInputView**: Mutable (client can modify)
- **RenderView**: Readonly

**Use cases**: Camera angle, input state, client-side preferences

### `secret()`

Marks a field as **server-only**. Never synchronized to clients.

- **TickView**: Excluded (not visible)
- **ApplyInputView**: Excluded
- **RenderView**: Excluded

**Use cases**: Server-side random seeds, anti-cheat data, hidden game logic

### `renderOnly()`

Marks a field as **render-only**. Local animation/visual state that doesn't affect simulation.

- **TickView**: Excluded
- **ApplyInputView**: Excluded
- **RenderView**: Mutable

**Use cases**: Animation frame, particle effects, visual interpolation state

### `predicted()`

Hints that this field should be **client-side predicted**. Used by the runtime for prediction/reconciliation logic.

- Does not affect view mutability
- Queryable at runtime via `schema.getFieldsByTag('predicted')`

### `interpolated()`

Hints that this field should be **interpolated** between server snapshots for smooth rendering.

- Does not affect view mutability
- Queryable at runtime via `schema.getFieldsByTag('interpolated')`

## Chaining Multiple Tags

Tags can be chained:

```typescript
lookAngle: number().clientAuth().predicted().interpolated()
```

The field will have all three tags. Tag effects are cumulative for exclusion/mutability rules.

## Recursive Container Handling

View types **recursively apply** to schemas inside containers. This means tags on fields inside a nested schema are respected even when that schema is inside a `map()` or `array()`:

```typescript
const playerSchema = schema({
  x: number(),
  lookAngle: number().clientAuth(),
  animFrame: number().renderOnly(),
});

const gameSchema = schema({
  players: map(playerSchema),
});

type GameRender = RenderView<typeof gameSchema>;
```

In `GameRender`, when iterating over `players`:
- `player.x` is **readonly** (normal field in RenderView)
- `player.lookAngle` is **readonly** (not renderOnly)
- `player.animFrame` is **mutable** (renderOnly field!)

```typescript
function render(state: GameRender) {
  for (const [id, player] of state.players) {
    player.animFrame += 1;  // ✓ Works! renderOnly is mutable
    player.x = 100;          // ✗ Error: readonly
  }
}
```

This works for:
- `map(schema)` - Map values get the recursive view applied
- `array(schema)` - Array items get the recursive view applied
- Nested schemas (schema containing schema)

## Runtime Tag Queries

Schemas expose methods for runtime introspection:

```typescript
// Get all field names with a specific tag
const interpolatedFields = playerSchema.getFieldsByTag('interpolated');
// ['x', 'y']

const clientAuthFields = playerSchema.getFieldsByTag('clientAuth');
// ['lookAngle']

// Get tags for a specific field
const tags = playerSchema.getFieldTags('lookAngle');
// { clientAuth: true, predicted: true, interpolated: true }
```

This enables the runtime to:
- Interpolate only `interpolated` fields between snapshots
- Apply prediction logic only to `predicted` fields
- Filter `secret` fields when serializing for network transmission

## Type System Architecture

### Tag Storage

Each field stores tags in a `_tags` property with a generic type parameter:

```typescript
class NumberField<Tags extends FieldTags = EmptyTags> {
  readonly _tags: Tags;
  
  clientAuth(): NumberField<Tags & { clientAuth: true }> {
    const clone = Object.create(this);
    clone._tags = { ...this._tags, clientAuth: true };
    return clone;
  }
}
```

The builder pattern creates a new instance with an extended tag type. This preserves type information through the chain.

### View Type Generation

View types use mapped types with key filtering and property-level readonly modifiers:

```typescript
// Simplified TickView structure
export type TickView<S extends AnySchema> = 
  // Mutable fields (not clientAuth)
  { -readonly [K in MutableKeys<S>]: DeepMutable<S["_fields"][K]["_type"]> } &
  // Readonly fields (clientAuth)
  { readonly [K in ReadonlyKeys<S>]: DeepReadonly<S["_fields"][K]["_type"]> };
```

Key insight: The `readonly` modifier must be on the **property**, not the value type. `DeepReadonly<number>` is just `number`; the property itself must be marked readonly.

### Tag Detection

The `FieldHasTag` helper checks if a field has a specific tag:

```typescript
type FieldHasTag<F extends AnyField, Tag extends keyof FieldTags> =
  F["_tags"] extends { [K in Tag]: true } ? true : false;
```

## Adding New Features

### Adding a New Tag

1. **Add to `FieldTags` type** in `types.ts`:
   ```typescript
   export type FieldTags = {
     // ... existing tags
     newTag?: true;
   };
   ```

2. **Add builder method to each field class** in `fields.ts`:
   ```typescript
   newTag(): NumberField<Tags & { newTag: true }> {
     const clone = Object.create(this);
     clone._tags = { ...this._tags, newTag: true };
     return clone;
   }
   ```

3. **Repeat for all field classes**: `NumberField`, `StringField`, `BooleanField`, `RefField`, `ArrayField`, `MapField`, `Schema`

4. **Update view types if needed** in `schema.ts` if the tag affects visibility or mutability

5. **Export from `index.ts`** if the tag type needs to be publicly accessible

### Adding a New Field Type

1. **Create the field class** implementing `FieldType<T, Tags>`:
   ```typescript
   class MyField<Tags extends FieldTags = EmptyTags> 
     implements FieldType<MyType, Tags> {
     readonly _type!: MyType;
     readonly _tags: Tags = {} as Tags;
     readonly _kind = "myKind" as const;
     // ... implement encode, decode, validate, etc.
   }
   ```

2. **Add all tag builder methods** (copy from existing field)

3. **Add factory function**:
   ```typescript
   export function myField(): MyField<EmptyTags> {
     return new MyField();
   }
   ```

4. **Export from `index.ts`**

### Modifying View Logic

View types are defined in `schema.ts`. The pattern is:

1. **Define key filter types** for the view (which fields are visible)
2. **Split keys into mutable/readonly sets** based on tags
3. **Intersect mapped types** with appropriate modifiers

Example for a hypothetical `DebugView` that only shows `secret` fields:

```typescript
type DebugViewKeys<S extends AnySchema> = {
  [K in keyof S["_fields"]]:
    FieldHasTag<S["_fields"][K], "secret"> extends true ? K : never
}[keyof S["_fields"]];

export type DebugView<S extends AnySchema> = Prettify<{
  -readonly [K in DebugViewKeys<S>]: S["_fields"][K]["_type"]
}>;
```

## Limitations

### 1. No Compile-Time Tag Conflict Detection

Nothing prevents conflicting tags:

```typescript
x: number().secret().renderOnly()  // Both - which wins?
```

At runtime, `secret` takes precedence (excluded from all views). Consider adding mutual exclusivity checks if this becomes a problem.

### 2. Type-Level Tags Aren't Runtime-Validated

The `_tags` object is set at runtime but not validated against the type parameter. A bug in a builder method could create a mismatch between the type and runtime value. The type system won't catch this.

### 3. `Prettify<A & B>` Flattens Type Display

IDE hovers show the flattened intersection result, which is usually helpful but can obscure the underlying structure when debugging type issues.

## Best Practices

1. **Keep render state separate**: Use `renderOnly` for animation/visual state that doesn't need network sync

2. **Mark client-owned state explicitly**: Use `clientAuth` for anything the client controls (input angles, preferences)

3. **Use `secret` sparingly**: Only for truly server-only data. Most game state should sync to clients.

4. **Combine `clientAuth` with `predicted`**: Client-authoritative fields are usually also predicted

5. **Tag interpolatable fields**: Use `interpolated` on position, rotation, and smooth values so the runtime knows what to interpolate

6. **Query tags at runtime**: Use `getFieldsByTag()` in your netcode to drive interpolation, prediction, and filtering logic dynamically
