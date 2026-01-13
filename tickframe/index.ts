// Schema types and builders
export {
  array,
  boolean,
  id,
  idx,
  map,
  nested,
  number,
  schema,
  Schema,
  string,
  ValidationError,
} from "./schema";
export type {
  ApplyInputView,
  FieldType,
  Id,
  Idx,
  Infer,
  InterpolateFn,
  RenderView,
  TickView,
  ValidateFn,
} from "./schema";

// Interpolation
export { interpolate, interpolateForRender, lerp, lerpAngle, snap } from "./simulation";
export type { RenderInterpolationContext } from "./simulation";

// Snapshot Buffer (for non-owned entity interpolation)
export { SnapshotBuffer } from "./simulation";
export type { Snapshot, SnapshotBracket } from "./simulation";

// Comparison
export { stateEquals } from "./simulation";

// Resimulation
export { gatherInputs, resimulate } from "./simulation";
export type { ResimulateOptions, ResimulateResult } from "./simulation";

// Clock
export { DEFAULT_CLOCK, ManualClock } from "./clock";
export type { Clock } from "./clock";

// Tick Synchronization
export { TickSynchronizer } from "./network";
export type { TickRunResult, TickSynchronizerOptions } from "./network";

// Messages
export { MessageType } from "./network";
export type { MessageTypeValue } from "./network";

// Transport
export type { ClientTransport, ServerTransport } from "./network";

// Types and Definitions
export type {
  ApplyInputFn,
  ClientDefinition,
  GameDefinition,
  OnJoinFn,
  OnLeaveFn,
  PlayerInput,
  RenderFn,
  RuntimeOptions,
  ServerDefinition,
  TickFn,
} from "./runtime";
export { DEFAULT_RUNTIME_OPTIONS, defineGame } from "./runtime";

// Runtime
export { ServerRuntime } from "./runtime";
export type { ServerRuntimeOptions } from "./runtime";

export { ClientRuntime } from "./runtime";
export type { ClientRuntimeOptions } from "./runtime";

// Runtime Builders
export {
  createClientRuntime,
  createServerRuntime,
  toClientDefinition,
  toServerDefinition,
} from "./runtime";

// Buffers
export { InputBuffer, StateBuffer } from "./buffers";
export type { InputEntry } from "./buffers";
