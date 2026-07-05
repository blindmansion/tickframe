import type { InputBuffer } from "../buffers";
import type { FieldType, Schema, ApplyInputView, TickView } from "../schema";
import type { ApplyInputFn, PlayerInput, TickFn } from "../runtime/types";

// Schema type alias for constraints
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySchema = Schema<any, any>;

// =============================================================================
// Input Gathering
// =============================================================================

/**
 * Gather inputs from all buffers at a specific tick.
 * Returns inputs sorted by playerId for deterministic ordering.
 *
 * @param inputBuffers - Map of playerId to InputBuffer
 * @param tick - The tick to gather inputs for
 * @returns Array of PlayerInput sorted by playerId
 */
export function gatherInputs<I>(
  inputBuffers: Map<string, InputBuffer<I>>,
  tick: number
): PlayerInput<I>[] {
  const inputs: PlayerInput<I>[] = [];

  for (const [playerId, buffer] of inputBuffers) {
    const input = buffer.get(tick);
    if (input !== undefined) {
      inputs.push({ playerId, input });
    }
  }

  // Sort by playerId for determinism
  inputs.sort((a, b) => a.playerId.localeCompare(b.playerId));

  return inputs;
}

// =============================================================================
// Resimulation
// =============================================================================

/**
 * Options for the resimulate function.
 */
export interface ResimulateOptions<S extends AnySchema, I, C> {
  /**
   * The apply input function to apply each player's input.
   */
  applyInputFn: ApplyInputFn<S, I, C>;

  /**
   * The tick function to run each step.
   */
  tickFn: TickFn<S, C>;

  /**
   * The state schema (for validation after each tick).
   */
  schema: S;

  /**
   * Input buffers to gather inputs from.
   * Can include buffers for multiple players.
   */
  inputBuffers: Map<string, InputBuffer<I>>;

  /**
   * The game configuration (passed to tick and applyInput functions).
   */
  config: C;

  /**
   * The state to simulate from.
   * **Warning**: This state is mutated in place.
   */
  state: S["_type"];

  /**
   * The tick to start simulating from (inclusive).
   */
  fromTick: number;

  /**
   * The tick to simulate to (exclusive).
   * The last tick simulated will be toTick - 1.
   */
  toTick: number;

  /**
   * Optional callback invoked before each tick runs.
   * Useful for restoring non-owned state to prevent drift during resimulation.
   *
   * @param tick - The tick about to run
   * @param state - The current state (can be mutated)
   */
  beforeTick?: (tick: number, state: S["_type"]) => void;

  /**
   * Optional callback invoked after each tick completes.
   * Useful for saving intermediate states to a buffer.
   *
   * @param tick - The tick that just completed
   * @param state - The state after this tick (same reference as options.state)
   */
  onTick?: (tick: number, state: S["_type"]) => void;
}

/**
 * Result of a resimulation.
 */
export interface ResimulateResult {
  /**
   * The number of ticks that were simulated.
   */
  ticksSimulated: number;
}

/**
 * Run multiple simulation ticks in sequence.
 *
 * This is the core resimulation primitive used for:
 * - **Prediction/Reconciliation**: Replay local inputs from a known server state
 * - **Rollback netcode**: Replay all player inputs after receiving corrections
 *
 * The state is mutated in place. After calling, the state object will reflect
 * the game state after running all ticks from `fromTick` to `toTick - 1`.
 *
 * @example
 * ```ts
 * // Reconciliation: replay from server tick to current tick
 * const serverState = stateBuffer.load(serverTick);
 * resimulate({
 *   applyInputFn: game.applyInput,
 *   tickFn: game.tick,
 *   schema: game.schema,
 *   inputBuffers: myInputBuffers,
 *   config,
 *   state: serverState,
 *   fromTick: serverTick,
 *   toTick: currentTick,
 *   onTick: (tick, state) => stateBuffer.save(tick, state),
 * });
 * ```
 *
 * @param options - Resimulation configuration
 * @returns Result containing the number of ticks simulated
 * @throws {ValidationError} If any tick produces invalid state
 */
export function resimulate<S extends AnySchema, I, C>(
  options: ResimulateOptions<S, I, C>
): ResimulateResult {
  const { applyInputFn, tickFn, inputBuffers, config, state, fromTick, toTick, beforeTick, onTick } =
    options;

  let ticksSimulated = 0;

  for (let tick = fromTick; tick < toTick; tick++) {
    // Invoke optional before-tick callback (e.g., restore non-owned state)
    beforeTick?.(tick, state);

    // Gather inputs for this tick from all buffers
    const inputs = gatherInputs(inputBuffers, tick);

    // Apply each input (clientAuth state mutations)
    // Cast to ApplyInputView - at runtime the underlying state is the same object
    for (const { playerId, input } of inputs) {
      applyInputFn(playerId, input, state as ApplyInputView<S>, config);
    }

    // Run the tick function (server-authoritative state mutations)
    // Cast to TickView - at runtime the underlying state is the same object
    tickFn(tick, state as TickView<S>, config);

    // Validate state after tick
    options.schema.assertValid(state);

    // Invoke optional callback
    onTick?.(tick, state);

    ticksSimulated++;
  }

  return { ticksSimulated };
}
