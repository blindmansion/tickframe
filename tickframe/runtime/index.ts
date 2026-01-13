// Types and definitions
export {
  type ApplyInputFn,
  type ClientDefinition,
  DEFAULT_RUNTIME_OPTIONS,
  defineGame,
  type GameDefinition,
  type OnJoinFn,
  type OnLeaveFn,
  type PlayerInput,
  type RenderFn,
  type RuntimeOptions,
  type ServerDefinition,
  type TickFn,
  type TransformInputFn,
} from "./types";

// Server runtime
export { ServerRuntime, type ServerRuntimeOptions } from "./server";

// Client runtime
export { ClientRuntime, type ClientRuntimeOptions } from "./client";

// Factory functions
export {
  createClientRuntime,
  createServerRuntime,
  toClientDefinition,
  toServerDefinition,
} from "./factory";
