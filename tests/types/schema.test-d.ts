import { describe, it, expectTypeOf, assertType } from "vitest";
import {
  schema,
  number,
  string,
  boolean,
  map,
  array,
  id,
  idx,
  type Id,
  type Idx,
  type TickView,
  type ApplyInputView,
  type RenderView,
  type Infer,
} from "tickframe";

// =============================================================================
// Helper: Linear interpolation for testing
// =============================================================================
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// =============================================================================
// Basic Type Inference
// =============================================================================

describe("schema type inference", () => {
  it("infers primitive field types", () => {
    const s = schema({
      x: number(),
      name: string(),
      active: boolean(),
    });

    type S = Infer<typeof s>;
    expectTypeOf<S>().toEqualTypeOf<{
      x: number;
      name: string;
      active: boolean;
    }>();
  });

  it("infers nested schema types", () => {
    const inner = schema({ value: number() });
    const outer = schema({ nested: inner });

    type Outer = Infer<typeof outer>;
    expectTypeOf<Outer>().toEqualTypeOf<{
      nested: { value: number };
    }>();
  });

  it("infers array field types", () => {
    const s = schema({
      numbers: array(number()),
      items: array(schema({ id: string() })),
    });

    type S = Infer<typeof s>;
    expectTypeOf<S>().toEqualTypeOf<{
      numbers: number[];
      items: { id: string }[];
    }>();
  });

  it("infers map field types", () => {
    const s = schema({
      scores: map(number()),
      entities: map(schema({ x: number(), y: number() })),
    });

    type S = Infer<typeof s>;
    expectTypeOf<S>().toEqualTypeOf<{
      scores: Map<string, number>;
      entities: Map<string, { x: number; y: number }>;
    }>();
  });
});

// =============================================================================
// TickView - Server Simulation View
// =============================================================================

describe("TickView", () => {
  it("makes all fields mutable by default", () => {
    const s = schema({
      x: number(),
      name: string(),
    });

    type View = TickView<typeof s>;

    // All fields should be mutable (no readonly)
    expectTypeOf<View>().toEqualTypeOf<{
      x: number;
      name: string;
    }>();
  });

  it("makes clientAuth fields readonly", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
    });

    type View = TickView<typeof s>;

    // x is mutable, lookAngle is readonly
    expectTypeOf<View>().toEqualTypeOf<{
      x: number;
      readonly lookAngle: number;
    }>();
  });

  it("excludes secret fields", () => {
    const s = schema({
      x: number(),
      internalState: string().secret(),
    });

    type View = TickView<typeof s>;

    // secret field should not be present
    expectTypeOf<View>().toEqualTypeOf<{ x: number }>();
  });

  it("excludes renderOnly fields", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
    });

    type View = TickView<typeof s>;

    // renderOnly field should not be present
    expectTypeOf<View>().toEqualTypeOf<{ x: number }>();
  });

  it("handles complex tag combinations", () => {
    const s = schema({
      health: number(), // mutable
      lookAngle: number().clientAuth(), // readonly
      secretKey: string().secret(), // excluded
      animFrame: number().renderOnly(), // excluded
    });

    type View = TickView<typeof s>;

    expectTypeOf<View>().toEqualTypeOf<{
      health: number;
      readonly lookAngle: number;
    }>();
  });

  it("recursively applies to nested schemas in maps", () => {
    const playerSchema = schema({
      x: number(),
      lookAngle: number().clientAuth(),
      secretToken: string().secret(),
    });

    const gameSchema = schema({
      players: map(playerSchema),
    });

    type View = TickView<typeof gameSchema>;

    // The map values should have TickView applied
    expectTypeOf<View>().toEqualTypeOf<{
      players: Map<string, { x: number; readonly lookAngle: number }>;
    }>();
  });

  it("recursively applies to nested schemas in arrays", () => {
    const projectileSchema = schema({
      x: number(),
      ownerId: string().clientAuth(),
    });

    const gameSchema = schema({
      projectiles: array(projectileSchema),
    });

    type View = TickView<typeof gameSchema>;

    expectTypeOf<View>().toEqualTypeOf<{
      projectiles: Array<{ x: number; readonly ownerId: string }>;
    }>();
  });
});

// =============================================================================
// ApplyInputView - Client Prediction View
// =============================================================================

describe("ApplyInputView", () => {
  it("makes all fields readonly by default", () => {
    const s = schema({
      x: number(),
      health: number(),
    });

    type View = ApplyInputView<typeof s>;

    // All fields should be readonly
    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      readonly health: number;
    }>();
  });

  it("makes only clientAuth fields mutable", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
    });

    type View = ApplyInputView<typeof s>;

    // x is readonly, lookAngle is mutable
    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      lookAngle: number;
    }>();
  });

  it("excludes secret and renderOnly fields", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
      secretKey: string().secret(),
      animFrame: number().renderOnly(),
    });

    type View = ApplyInputView<typeof s>;

    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      lookAngle: number;
    }>();
  });

  it("recursively applies to nested schemas in maps", () => {
    const playerSchema = schema({
      x: number(),
      lookAngle: number().clientAuth(),
    });

    const gameSchema = schema({
      players: map(playerSchema),
    });

    type View = ApplyInputView<typeof gameSchema>;

    // Map should be readonly, but values have ApplyInputView applied
    expectTypeOf<View>().toEqualTypeOf<{
      readonly players: ReadonlyMap<
        string,
        { readonly x: number; lookAngle: number }
      >;
    }>();
  });
});

// =============================================================================
// RenderView - Rendering View
// =============================================================================

describe("RenderView", () => {
  it("makes all fields readonly by default", () => {
    const s = schema({
      x: number(),
      health: number(),
    });

    type View = RenderView<typeof s>;

    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      readonly health: number;
    }>();
  });

  it("makes only renderOnly fields mutable", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
    });

    type View = RenderView<typeof s>;

    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      animFrame: number;
    }>();
  });

  it("excludes only secret fields (not renderOnly)", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
      secretKey: string().secret(),
    });

    type View = RenderView<typeof s>;

    // renderOnly IS visible (and mutable), secret is excluded
    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      animFrame: number;
    }>();
  });

  it("includes clientAuth fields as readonly", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
      animFrame: number().renderOnly(),
    });

    type View = RenderView<typeof s>;

    expectTypeOf<View>().toEqualTypeOf<{
      readonly x: number;
      readonly lookAngle: number;
      animFrame: number;
    }>();
  });

  it("recursively applies to nested schemas", () => {
    const playerSchema = schema({
      x: number(),
      animFrame: number().renderOnly(),
      secretToken: string().secret(),
    });

    const gameSchema = schema({
      players: map(playerSchema),
    });

    type View = RenderView<typeof gameSchema>;

    expectTypeOf<View>().toEqualTypeOf<{
      readonly players: ReadonlyMap<
        string,
        { readonly x: number; animFrame: number }
      >;
    }>();
  });
});

// =============================================================================
// renderOnly initializers
// =============================================================================

describe("Schema.initRenderOnly", () => {
  it("accepts only renderOnly keys and provides a readonly owner object", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
      shake: number().renderOnly(),
    }).initRenderOnly({
      animFrame: (owner) => {
        // owner is readonly
        // @ts-expect-error cannot assign to readonly owner
        owner.x = 123;
        return owner.x + 1;
      },
      shake: (owner) => owner.x * 2,
      // @ts-expect-error non-renderOnly key not allowed
      x: () => 0,
    });

    expectTypeOf(s).toEqualTypeOf(s);
  });
});

// =============================================================================
// Id<T> Branded Type (string references to Map entities)
// =============================================================================

describe("id() branded type", () => {
  const playerSchema = schema({ x: number(), y: number(), name: string() });

  it("infers as Id<T> branded string", () => {
    const s = schema({ playerId: id(playerSchema) });
    type S = Infer<typeof s>;

    // Should be Id<Player>, which extends string
    type Player = Infer<typeof playerSchema>;
    expectTypeOf<S["playerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("is assignable from string literals", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema),
      x: number(),
    });

    type Projectile = Infer<typeof projectileSchema>;

    // String literals should be assignable to Id<T>
    const proj: Projectile = {
      ownerId: "player-1",
      x: 0,
    };
    assertType<Projectile>(proj);
  });

  it("is assignable to string (for map.get() etc)", () => {
    const s = schema({ playerId: id(playerSchema) });
    type S = Infer<typeof s>;

    // Id<T> should be usable wherever string is expected
    expectTypeOf<S["playerId"]>().toMatchTypeOf<string>();
  });

  it("preserves type through TickView", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema),
      x: number(),
    });

    type View = TickView<typeof projectileSchema>;
    type Player = Infer<typeof playerSchema>;

    // Id<T> should remain Id<T> in views, not become a weird object type
    expectTypeOf<View["ownerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("preserves type through ApplyInputView", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema).clientAuth(),
      x: number(),
    });

    type View = ApplyInputView<typeof projectileSchema>;
    type Player = Infer<typeof playerSchema>;

    expectTypeOf<View["ownerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("preserves type through RenderView", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema),
      x: number(),
    });

    type View = RenderView<typeof projectileSchema>;
    type Player = Infer<typeof playerSchema>;

    expectTypeOf<View["ownerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("works in map values", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema),
      x: number(),
    });

    const gameSchema = schema({
      projectiles: map(projectileSchema),
    });

    type View = TickView<typeof gameSchema>;
    type Player = Infer<typeof playerSchema>;

    // Map values should preserve Id<T>
    type ProjectileView = View["projectiles"] extends Map<string, infer V>
      ? V
      : never;
    expectTypeOf<ProjectileView["ownerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("works in arrays", () => {
    const projectileSchema = schema({
      ownerId: id(playerSchema),
      x: number(),
    });

    const gameSchema = schema({
      projectiles: array(projectileSchema),
    });

    type View = TickView<typeof gameSchema>;
    type Player = Infer<typeof playerSchema>;

    // Array items should preserve Id<T>
    type ProjectileView = View["projectiles"][number];
    expectTypeOf<ProjectileView["ownerId"]>().toEqualTypeOf<Id<Player>>();
  });

  it("supports tags", () => {
    const s = schema({
      normalId: id(playerSchema),
      clientId: id(playerSchema).clientAuth(),
      secretId: id(playerSchema).secret(),
      renderId: id(playerSchema).renderOnly(),
    });

    type Tick = TickView<typeof s>;
    type Apply = ApplyInputView<typeof s>;
    type Render = RenderView<typeof s>;

    // TickView: normalId mutable, clientId readonly, secretId/renderId excluded
    expectTypeOf<Tick>().toHaveProperty("normalId");
    expectTypeOf<Tick>().toHaveProperty("clientId");
    // @ts-expect-error secret fields excluded from TickView
    type _secretInTick = Tick["secretId"];
    // @ts-expect-error renderOnly fields excluded from TickView
    type _renderInTick = Tick["renderId"];

    // ApplyInputView: normalId readonly, clientId mutable
    expectTypeOf<Apply>().toHaveProperty("normalId");
    expectTypeOf<Apply>().toHaveProperty("clientId");

    // RenderView: normalId/clientId readonly, renderId mutable, secretId excluded
    expectTypeOf<Render>().toHaveProperty("normalId");
    expectTypeOf<Render>().toHaveProperty("renderId");
    // @ts-expect-error secret fields excluded from RenderView
    type _secretInRender = Render["secretId"];
  });
});

// =============================================================================
// Idx<T> Branded Type (numeric indices to Array entities)
// =============================================================================

describe("idx() branded type", () => {
  const itemSchema = schema({ value: number(), label: string() });

  it("infers as Idx<T> branded number", () => {
    const s = schema({ itemIndex: idx(itemSchema) });
    type S = Infer<typeof s>;

    type Item = Infer<typeof itemSchema>;
    expectTypeOf<S["itemIndex"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("is assignable from number literals", () => {
    const s = schema({
      selectedIdx: idx(itemSchema),
      count: number(),
    });

    type S = Infer<typeof s>;

    const state: S = {
      selectedIdx: 0,
      count: 10,
    };
    assertType<S>(state);
  });

  it("is assignable to number (for array access)", () => {
    const s = schema({ itemIndex: idx(itemSchema) });
    type S = Infer<typeof s>;

    // Idx<T> should be usable wherever number is expected
    expectTypeOf<S["itemIndex"]>().toMatchTypeOf<number>();
  });

  it("preserves type through TickView", () => {
    const s = schema({
      selectedIdx: idx(itemSchema),
      items: array(itemSchema),
    });

    type View = TickView<typeof s>;
    type Item = Infer<typeof itemSchema>;

    expectTypeOf<View["selectedIdx"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("preserves type through ApplyInputView", () => {
    const s = schema({
      selectedIdx: idx(itemSchema).clientAuth(),
      items: array(itemSchema),
    });

    type View = ApplyInputView<typeof s>;
    type Item = Infer<typeof itemSchema>;

    expectTypeOf<View["selectedIdx"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("preserves type through RenderView", () => {
    const s = schema({
      selectedIdx: idx(itemSchema),
      items: array(itemSchema),
    });

    type View = RenderView<typeof s>;
    type Item = Infer<typeof itemSchema>;

    expectTypeOf<View["selectedIdx"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("works in nested schemas", () => {
    const inventorySchema = schema({
      items: array(itemSchema),
      activeSlot: idx(itemSchema),
    });

    const playerSchema = schema({
      inventory: inventorySchema,
    });

    type View = TickView<typeof playerSchema>;
    type Item = Infer<typeof itemSchema>;

    expectTypeOf<View["inventory"]["activeSlot"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("supports tags", () => {
    const s = schema({
      normalIdx: idx(itemSchema),
      clientIdx: idx(itemSchema).clientAuth(),
      secretIdx: idx(itemSchema).secret(),
      renderIdx: idx(itemSchema).renderOnly(),
    });

    type Tick = TickView<typeof s>;
    type Apply = ApplyInputView<typeof s>;
    type Render = RenderView<typeof s>;

    // TickView: normalIdx mutable, clientIdx readonly, secretIdx/renderIdx excluded
    expectTypeOf<Tick>().toHaveProperty("normalIdx");
    expectTypeOf<Tick>().toHaveProperty("clientIdx");
    // @ts-expect-error secret fields excluded from TickView
    type _secretInTick = Tick["secretIdx"];
    // @ts-expect-error renderOnly fields excluded from TickView
    type _renderInTick = Tick["renderIdx"];

    // ApplyInputView: normalIdx readonly, clientIdx mutable
    expectTypeOf<Apply>().toHaveProperty("normalIdx");
    expectTypeOf<Apply>().toHaveProperty("clientIdx");

    // RenderView: normalIdx/clientIdx readonly, renderIdx mutable, secretIdx excluded
    expectTypeOf<Render>().toHaveProperty("normalIdx");
    expectTypeOf<Render>().toHaveProperty("renderIdx");
    // @ts-expect-error secret fields excluded from RenderView
    type _secretInRender = Render["secretIdx"];
  });
});

// =============================================================================
// Id and Idx together
// =============================================================================

describe("id() and idx() together", () => {
  it("can reference different entity types in same schema", () => {
    const playerSchema = schema({ x: number(), y: number() });
    const itemSchema = schema({ name: string(), power: number() });

    const projectileSchema = schema({
      ownerId: id(playerSchema),
      targetIdx: idx(itemSchema),
      damage: number(),
    });

    type Projectile = Infer<typeof projectileSchema>;
    type Player = Infer<typeof playerSchema>;
    type Item = Infer<typeof itemSchema>;

    expectTypeOf<Projectile["ownerId"]>().toEqualTypeOf<Id<Player>>();
    expectTypeOf<Projectile["targetIdx"]>().toEqualTypeOf<Idx<Item>>();
  });

  it("both preserved correctly in view types", () => {
    const playerSchema = schema({ x: number() });
    const slotSchema = schema({ item: string() });

    const gameSchema = schema({
      currentPlayer: id(playerSchema),
      selectedSlot: idx(slotSchema).clientAuth(),
      score: number(),
    });

    type Tick = TickView<typeof gameSchema>;
    type Player = Infer<typeof playerSchema>;
    type Slot = Infer<typeof slotSchema>;

    // currentPlayer is mutable Id<Player>
    expectTypeOf<Tick["currentPlayer"]>().toEqualTypeOf<Id<Player>>();
    // selectedSlot is readonly Idx<Slot> (because clientAuth)
    expectTypeOf<Tick["selectedSlot"]>().toEqualTypeOf<Idx<Slot>>();
  });
});

// =============================================================================
// Builder Method Type Preservation
// =============================================================================

describe("builder methods preserve types", () => {
  it("interpolate() preserves field type", () => {
    const s = schema({
      x: number().interpolate(lerp),
    });

    type S = Infer<typeof s>;
    expectTypeOf<S>().toEqualTypeOf<{ x: number }>();
  });

  it("check() preserves field type", () => {
    const s = schema({
      health: number().check((v) => v >= 0 && v <= 100),
    });

    type S = Infer<typeof s>;
    expectTypeOf<S>().toEqualTypeOf<{ health: number }>();
  });

  it("tags can be chained", () => {
    const s = schema({
      field: number().interpolate(lerp).clientAuth(),
    });

    type View = TickView<typeof s>;
    // Should be readonly in TickView because of clientAuth
    expectTypeOf<View>().toEqualTypeOf<{ readonly field: number }>();
  });
});

// =============================================================================
// Compile-Time Enforcement (using @ts-expect-error)
// =============================================================================

describe("compile-time enforcement", () => {
  it("prevents mutation of clientAuth fields in TickView", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
    });

    type View = TickView<typeof s>;

    // This should work - x is mutable
    const view = {} as View;
    view.x = 10;

    // This should fail - lookAngle is readonly
    // @ts-expect-error Cannot assign to 'lookAngle' because it is a read-only property
    view.lookAngle = 45;
  });

  it("prevents mutation of non-clientAuth fields in ApplyInputView", () => {
    const s = schema({
      x: number(),
      lookAngle: number().clientAuth(),
    });

    type View = ApplyInputView<typeof s>;

    // This should work - lookAngle is mutable
    const view = {} as View;
    view.lookAngle = 45;

    // This should fail - x is readonly
    // @ts-expect-error Cannot assign to 'x' because it is a read-only property
    view.x = 10;
  });

  it("prevents mutation of non-renderOnly fields in RenderView", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
    });

    type View = RenderView<typeof s>;

    // This should work - animFrame is mutable
    const view = {} as View;
    view.animFrame = 5;

    // This should fail - x is readonly
    // @ts-expect-error Cannot assign to 'x' because it is a read-only property
    view.x = 10;
  });

  it("prevents access to secret fields in TickView", () => {
    const s = schema({
      x: number(),
      secretKey: string().secret(),
    });

    type View = TickView<typeof s>;
    const view = {} as View;

    // This should fail - secretKey doesn't exist on TickView
    // @ts-expect-error Property 'secretKey' does not exist on type
    view.secretKey;
  });

  it("prevents access to renderOnly fields in TickView", () => {
    const s = schema({
      x: number(),
      animFrame: number().renderOnly(),
    });

    type View = TickView<typeof s>;
    const view = {} as View;

    // This should fail - animFrame doesn't exist on TickView
    // @ts-expect-error Property 'animFrame' does not exist on type
    view.animFrame;
  });
});
