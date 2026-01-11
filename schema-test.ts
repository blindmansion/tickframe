/**
 * Schema Tag System Type Tests
 *
 * This file demonstrates the TypeScript features of the tag-based schema system.
 * Uncomment the ERROR sections to see TypeScript catch the violations.
 */

import {
  schema,
  number,
  string,
  boolean,
  array,
  map,
  type TickView,
  type ApplyInputView,
  type RenderView,
  type Infer,
  type InferTags,
  type HasTag,
} from "./tickframe/schema";

// =============================================================================
// 1. Basic Schema Definition with Tags
// =============================================================================

const playerSchema = schema({
  // Normal state - server authoritative, synced to clients
  x: number().interpolated(),
  y: number().interpolated(),
  health: number(),
  name: string(),
  isAlive: boolean(),

  // Client authoritative - only the owning client can modify
  lookAngle: number().clientAuth().predicted(),
  inputSequence: number().clientAuth(),

  // Render only - local animation state, not synced
  animFrame: number().renderOnly(),
  walkCycle: number().renderOnly(),

  // Server secret - never sent to clients
  respawnTimer: number().secret(),
  internalScore: number().secret(),
});

// Infer the full type (all fields, mutable)
type Player = Infer<typeof playerSchema>;

// =============================================================================
// 2. Tag Inference
// =============================================================================

// Check that tags are preserved on individual fields
type XTags = InferTags<(typeof playerSchema)["_fields"]["x"]>;
// Should be: { interpolated: true }

type LookAngleTags = InferTags<(typeof playerSchema)["_fields"]["lookAngle"]>;
// Should be: { clientAuth: true, predicted: true }

// HasTag helper
type XIsInterpolated = HasTag<
  (typeof playerSchema)["_fields"]["x"],
  "interpolated"
>;
// Should be: true

type XIsSecret = HasTag<(typeof playerSchema)["_fields"]["x"], "secret">;
// Should be: false

// =============================================================================
// 3. TickView - Server Simulation
// =============================================================================

type PlayerTick = TickView<typeof playerSchema>;

function serverTick(player: PlayerTick) {
  // ✓ Can mutate normal server-authoritative fields
  player.x = 100;
  player.y = 200;
  player.health = 50;
  player.name = "NewName";
  player.isAlive = false;

  // ✓ Can READ client-authoritative fields
  const angle = player.lookAngle;
  console.log("Look angle:", angle);

  // ✗ ERROR: Cannot mutate client-authoritative fields (readonly)
  // Uncomment to see error:
  // player.lookAngle = 45;
  // player.inputSequence = 10;

  // ✗ ERROR: Cannot access renderOnly fields (excluded from TickView)
  // Uncomment to see error:
  // const frame = player.animFrame;
  // const cycle = player.walkCycle;
}

// =============================================================================
// 4. ApplyInputView - Client Prediction
// =============================================================================

type PlayerInput = ApplyInputView<typeof playerSchema>;

function applyPlayerInput(
  player: PlayerInput,
  input: { angle: number; seq: number }
) {
  // ✓ Can mutate client-authoritative fields
  player.lookAngle = input.angle;
  player.inputSequence = input.seq;

  // ✓ Can READ server-authoritative fields
  const currentX = player.x;
  const currentHealth = player.health;
  console.log("Current position:", currentX, "Health:", currentHealth);

  // ✗ ERROR: Cannot mutate server-authoritative fields (readonly)
  // Uncomment to see error:
  // player.x = 100;
  // player.y = 200;
  // player.health = 50;
  // player.name = "Hacker";
  // player.isAlive = true;

  // ✗ ERROR: Cannot access renderOnly fields (excluded)
  // Uncomment to see error:
  // const frame = player.animFrame;

  // ✗ ERROR: Cannot access secret fields (excluded)
  // Uncomment to see error:
  // const timer = player.respawnTimer;
}

// =============================================================================
// 5. RenderView - Rendering
// =============================================================================

type PlayerRender = RenderView<typeof playerSchema>;

function renderPlayer(player: PlayerRender, dt: number) {
  // ✓ Can mutate renderOnly fields
  player.animFrame += dt * 10;
  player.walkCycle = (player.walkCycle + dt) % 1;

  // ✓ Can READ all synced fields
  const x = player.x;
  const y = player.y;
  const health = player.health;
  const angle = player.lookAngle;
  console.log("Rendering at", x, y, "health:", health, "angle:", angle);

  // ✗ ERROR: Cannot mutate simulation state (readonly)
  // Uncomment to see error:
  // player.x = 100;
  // player.y = 200;
  // player.health = 50;
  // player.lookAngle = 45;
  // player.name = "Changed";

  // ✗ ERROR: Cannot access secret fields (excluded)
  // Uncomment to see error:
  // const timer = player.respawnTimer;
}

// =============================================================================
// 6. Nested Schemas with Tags
// =============================================================================

const positionSchema = schema({
  x: number().interpolated(),
  y: number().interpolated(),
});

const projectileSchema = schema({
  pos: positionSchema, // Nested schema
  velocity: number(),
  damage: number().secret(), // Server-only damage value
  trailAlpha: number().renderOnly(), // Render-only trail effect
});

type ProjectileTick = TickView<typeof projectileSchema>;
type ProjectileRender = RenderView<typeof projectileSchema>;

function tickProjectile(proj: ProjectileTick) {
  // ✓ Can mutate nested position
  proj.pos.x += proj.velocity;
  proj.pos.y += 0;

  // ✗ ERROR: trailAlpha excluded from TickView
  // Uncomment to see error:
  // const alpha = proj.trailAlpha;
}

function renderProjectile(proj: ProjectileRender, dt: number) {
  // ✓ Can mutate renderOnly
  proj.trailAlpha *= 0.95;

  // ✓ Can read position
  console.log("Projectile at", proj.pos.x, proj.pos.y);

  // ✗ ERROR: Cannot mutate position (readonly in render)
  // Uncomment to see error:
  // proj.pos.x = 100;
  // proj.velocity = 50;
}

// =============================================================================
// 7. Containers with Nested Schemas - Recursive View Types
// =============================================================================

// View types recursively apply to schemas inside containers!
// This means tags on fields INSIDE a schema in a map/array are respected.

const gameSchema = schema({
  tick: number(),
  players: map(playerSchema), // Map containing playerSchema
  scores: array(number()),
  debugInfo: string().secret(),
});

type GameTick = TickView<typeof gameSchema>;
type GameRender = RenderView<typeof gameSchema>;

function tickGame(state: GameTick) {
  state.tick += 1;

  // ✓ Can mutate arrays of primitives
  state.scores.push(100);
  state.scores[0] = 50;

  // ✓ Can iterate players map
  for (const [id, player] of state.players) {
    // ✓ Can mutate normal fields inside each player (recursive TickView!)
    player.x += 1;
    player.y += 1;
    player.health -= 1;

    // ✓ Can READ clientAuth fields
    console.log("Player", id, "looking at", player.lookAngle);

    // ✗ ERROR: Cannot mutate clientAuth fields (readonly in TickView)
    // Uncomment to see error:
    // player.lookAngle = 45;

    // ✗ ERROR: renderOnly fields are excluded from TickView
    // Uncomment to see error:
    // player.animFrame = 10;
  }

  // ✗ ERROR: debugInfo is secret, excluded from TickView
  // Uncomment to see error:
  // state.debugInfo = "test";
}

function renderGame(state: GameRender) {
  console.log("Rendering tick", state.tick);

  // ✓ Can iterate players (the map itself is readonly)
  for (const [id, player] of state.players) {
    // ✓ Can READ simulation fields
    console.log("Player", id, "at", player.x, player.y);

    // ✓ Can MUTATE renderOnly fields inside each player (recursive RenderView!)
    player.animFrame += 1;
    player.walkCycle = (player.walkCycle + 0.1) % 1;

    // ✗ ERROR: Cannot mutate simulation state (readonly in RenderView)
    // Uncomment to see error:
    // player.x = 100;
    // player.health = 50;
  }

  // ✗ ERROR: Cannot mutate top-level fields (readonly in RenderView)
  // Uncomment to see error:
  // state.tick = 100;
}

// =============================================================================
// 8. Chaining Multiple Tags
// =============================================================================

const complexFieldSchema = schema({
  // A field can have multiple tags
  predictedPosition: number().clientAuth().predicted().interpolated(),
});

type ComplexTags = InferTags<
  (typeof complexFieldSchema)["_fields"]["predictedPosition"]
>;
// Should be: { clientAuth: true, predicted: true, interpolated: true }

// Verify the tags are present
type HasClientAuth = HasTag<
  (typeof complexFieldSchema)["_fields"]["predictedPosition"],
  "clientAuth"
>;
type HasPredicted = HasTag<
  (typeof complexFieldSchema)["_fields"]["predictedPosition"],
  "predicted"
>;
type HasInterpolated = HasTag<
  (typeof complexFieldSchema)["_fields"]["predictedPosition"],
  "interpolated"
>;

// All should be true
const _checkClientAuth: HasClientAuth = true;
const _checkPredicted: HasPredicted = true;
const _checkInterpolated: HasInterpolated = true;

// =============================================================================
// 9. Runtime Tag Queries
// =============================================================================

// The schema exposes runtime methods for querying tags
const interpolatedFields = playerSchema.getFieldsByTag("interpolated");
console.log("Interpolated fields:", interpolatedFields); // ["x", "y"]

const clientAuthFields = playerSchema.getFieldsByTag("clientAuth");
console.log("Client auth fields:", clientAuthFields); // ["inputSequence", "lookAngle"]

const secretFields = playerSchema.getFieldsByTag("secret");
console.log("Secret fields:", secretFields); // ["internalScore", "respawnTimer"]

const renderOnlyFields = playerSchema.getFieldsByTag("renderOnly");
console.log("RenderOnly fields:", renderOnlyFields); // ["animFrame", "walkCycle"]

const xTags = playerSchema.getFieldTags("x");
console.log("X field tags:", xTags); // { interpolated: true }

const lookAngleTags = playerSchema.getFieldTags("lookAngle");
console.log("LookAngle field tags:", lookAngleTags); // { clientAuth: true, predicted: true }

// =============================================================================
// 10. Type-Level Verification (compile-time checks)
// =============================================================================

// Verify TickView excludes secret and renderOnly fields
type TickHasX = "x" extends keyof PlayerTick ? true : false;
type TickHasSecret = "respawnTimer" extends keyof PlayerTick ? true : false;
type TickHasRenderOnly = "animFrame" extends keyof PlayerTick ? true : false;

const _tickHasX: TickHasX = true;
const _tickHasSecret: TickHasSecret = false; // excluded
const _tickHasRenderOnly: TickHasRenderOnly = false; // excluded

// Verify ApplyInputView excludes secret and renderOnly fields
type InputHasX = "x" extends keyof PlayerInput ? true : false;
type InputHasClientAuth = "lookAngle" extends keyof PlayerInput ? true : false;
type InputHasSecret = "respawnTimer" extends keyof PlayerInput ? true : false;

const _inputHasX: InputHasX = true;
const _inputHasClientAuth: InputHasClientAuth = true;
const _inputHasSecret: InputHasSecret = false; // excluded

// Verify RenderView excludes only secret fields, includes renderOnly
type RenderHasX = "x" extends keyof PlayerRender ? true : false;
type RenderHasRenderOnly = "animFrame" extends keyof PlayerRender
  ? true
  : false;
type RenderHasSecret = "respawnTimer" extends keyof PlayerRender ? true : false;

const _renderHasX: RenderHasX = true;
const _renderHasRenderOnly: RenderHasRenderOnly = true; // included!
const _renderHasSecret: RenderHasSecret = false; // excluded

console.log("All type checks passed!");

// =============================================================================
// 11. Error Demonstration (uncomment to see TypeScript errors)
// =============================================================================

/*
// ERROR: Trying to modify readonly field in TickView
function badServerTick(player: PlayerTick) {
  player.lookAngle = 45; // Error: Cannot assign to 'lookAngle' because it is a read-only property
}

// ERROR: Trying to modify readonly field in ApplyInputView  
function badApplyInput(player: PlayerInput) {
  player.x = 100; // Error: Cannot assign to 'x' because it is a read-only property
}

// ERROR: Trying to modify readonly field in RenderView
function badRender(player: PlayerRender) {
  player.x = 100; // Error: Cannot assign to 'x' because it is a read-only property
}

// ERROR: Trying to access excluded field
function badAccess(player: PlayerTick) {
  console.log(player.animFrame); // Error: Property 'animFrame' does not exist on type 'PlayerTick'
  console.log(player.respawnTimer); // Error: Property 'respawnTimer' does not exist on type 'PlayerTick'
}
*/
