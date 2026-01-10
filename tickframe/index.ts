// Schema types and builders
export {
  array,
  boolean,
  map,
  nested,
  number,
  ref,
  schema,
  Schema,
  string,
  ValidationError,
} from "./schema";
export type {
  FieldType,
  Infer,
  InterpolateFn,
  Ref,
  ValidateFn,
} from "./schema";

// Interpolation
export { interpolate, lerp, lerpAngle, snap } from "./interpolation";

// Comparison
export { stateEquals } from "./comparison";

// Resimulation
export { gatherInputs, resimulate } from "./resimulation";
export type { ResimulateOptions, ResimulateResult } from "./resimulation";

// Clock
export { DEFAULT_CLOCK, ManualClock } from "./clock";
export type { Clock } from "./clock";

// Tick Synchronization
export { TickSynchronizer } from "./sync";
export type { TickRunResult, TickSynchronizerOptions } from "./sync";

// Messages
export { MessageType } from "./messages";
export type { MessageTypeValue } from "./messages";

// Transport
export type { ClientTransport, ServerTransport } from "./transport";

// Types and Definitions
export type {
  ClientDefinition,
  GameDefinition,
  OnJoinFn,
  OnLeaveFn,
  PlayerInput,
  RenderFn,
  RuntimeOptions,
  ServerDefinition,
  TickFn,
} from "./types";
export { DEFAULT_RUNTIME_OPTIONS, defineGame } from "./types";

// Runtime
export { ServerRuntime } from "./serverRuntime";
export type { ServerRuntimeOptions } from "./serverRuntime";

export { ClientRuntime } from "./clientRuntime";
export type { ClientRuntimeOptions } from "./clientRuntime";

// Runtime Builders
export {
  createClientRuntime,
  createServerRuntime,
  toClientDefinition,
  toServerDefinition,
} from "./buildRuntimes";

// Buffers
export { InputBuffer, StateBuffer } from "./buffers";
