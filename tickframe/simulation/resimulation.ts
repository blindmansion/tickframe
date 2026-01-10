import type { InputBuffer } from "../buffers";
import type { FieldType } from "../schema";
import type { PlayerInput, TickFn } from "../runtime/types";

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
export interface ResimulateOptions<S, I, C> {
  /**
   * The tick function to run each step.
   */
  tickFn: TickFn<S, I, C>;

  /**
   * The state schema (for validation after each tick).
   */
  schema: FieldType<S>;

  /**
   * Input buffers to gather inputs from.
   * Can include buffers for multiple players.
   */
  inputBuffers: Map<string, InputBuffer<I>>;

  /**
   * The game configuration (passed to tickFn).
   */
  config: C;

  /**
   * The state to simulate from.
   * **Warning**: This state is mutated in place.
   */
  state: S;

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
   * Optional callback invoked after each tick completes.
   * Useful for saving intermediate states to a buffer.
   *
   * @param tick - The tick that just completed
   * @param state - The state after this tick (same reference as options.state)
   */
  onTick?: (tick: number, state: S) => void;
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
export function resimulate<S, I, C>(
  options: ResimulateOptions<S, I, C>
): ResimulateResult {
  const { tickFn, inputBuffers, config, state, fromTick, toTick, onTick } =
    options;

  let ticksSimulated = 0;

  for (let tick = fromTick; tick < toTick; tick++) {
    // Gather inputs for this tick from all buffers
    const inputs = gatherInputs(inputBuffers, tick);

    // Run the tick function (mutates state)
    tickFn(tick, state, inputs, config);

    // Validate state after tick
    options.schema.assertValid(state);

    // Invoke optional callback
    onTick?.(tick, state);

    ticksSimulated++;
  }

  return { ticksSimulated };
}
