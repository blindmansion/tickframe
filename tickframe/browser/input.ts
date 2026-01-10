import type { FieldType, Infer } from "../schema";

// =============================================================================
// Input Collector
// =============================================================================

/**
 * Configuration options for InputCollector.
 */
export interface InputCollectorOptions<S extends FieldType<unknown>> {
  /**
   * The input schema for validation.
   */
  schema: S;

  /**
   * The initial input state.
   * This is the default value that will be restored after flush() or reset().
   */
  initial: Infer<S>;

  /**
   * Custom merge function for combining input updates.
   * By default, uses Object.assign for shallow merging.
   *
   * @param current - The current accumulated input.
   * @param update - The partial update to apply.
   * @returns The merged input.
   */
  merge?: (current: Infer<S>, update: Partial<Infer<S>>) => Infer<S>;
}

/**
 * InputCollector accumulates input state between ticks.
 *
 * This is useful when input events arrive asynchronously (keyboard, mouse,
 * gamepad) but you want to sample input once per tick. The collector
 * aggregates updates and provides a consistent snapshot at tick time.
 *
 * @example
 * ```ts
 * const input = new InputCollector({
 *   schema: inputSchema,
 *   initial: { moveX: 0, moveY: 0, fire: false },
 * });
 *
 * // Update from event handlers
 * document.addEventListener("keydown", (e) => {
 *   if (e.key === "ArrowRight") input.set("moveX", 1);
 *   if (e.key === "ArrowLeft") input.set("moveX", -1);
 *   if (e.key === " ") input.set("fire", true);
 * });
 *
 * document.addEventListener("keyup", (e) => {
 *   if (e.key === "ArrowRight" || e.key === "ArrowLeft") input.set("moveX", 0);
 *   if (e.key === " ") input.set("fire", false);
 * });
 *
 * // In the game loop, get the accumulated input
 * const loop = new ClientLoop({
 *   runtime,
 *   onInput: () => input.peek(),
 * });
 * ```
 *
 * @example
 * ```ts
 * // For one-shot inputs (like "fire" that should only be true for one tick),
 * // use flush() to reset after reading:
 * const loop = new ClientLoop({
 *   runtime,
 *   onInput: () => {
 *     const i = input.peek();
 *     // Reset one-shot fields after reading
 *     input.set("fire", false);
 *     return i;
 *   },
 * });
 * ```
 */
export class InputCollector<S extends FieldType<unknown>> {
  private readonly schema: S;
  private readonly defaultInput: Infer<S>;
  private readonly mergeFn: (
    current: Infer<S>,
    update: Partial<Infer<S>>
  ) => Infer<S>;

  private current: Infer<S>;

  constructor(options: InputCollectorOptions<S>) {
    this.schema = options.schema;
    this.defaultInput = options.initial;
    this.mergeFn =
      options.merge ??
      ((current, update) => Object.assign({}, current, update) as Infer<S>);

    // Start with a clone of the default
    this.current = structuredClone(this.defaultInput);
  }

  /**
   * Set a single field value.
   *
   * @param key - The field name.
   * @param value - The value to set.
   */
  set<K extends keyof Infer<S>>(key: K, value: Infer<S>[K]): void {
    (this.current as Record<K, Infer<S>[K]>)[key] = value;
  }

  /**
   * Update multiple fields at once.
   *
   * @param partial - An object with the fields to update.
   */
  update(partial: Partial<Infer<S>>): void {
    this.current = this.mergeFn(this.current, partial);
  }

  /**
   * Get the current accumulated input without resetting.
   *
   * @returns A clone of the current input state.
   */
  peek(): Infer<S> {
    return structuredClone(this.current);
  }

  /**
   * Get the current accumulated input and reset to defaults.
   * Useful for one-shot inputs that should only fire once.
   *
   * @returns The current input state (not cloned - caller owns it).
   */
  flush(): Infer<S> {
    const result = this.current;
    this.current = structuredClone(this.defaultInput);
    return result;
  }

  /**
   * Reset input to the default state.
   */
  reset(): void {
    this.current = structuredClone(this.defaultInput);
  }

  /**
   * Get the input schema.
   */
  getSchema(): S {
    return this.schema;
  }
}

// =============================================================================
// Keyboard Helper
// =============================================================================

/**
 * A simple keyboard state tracker.
 *
 * Tracks which keys are currently pressed and provides a convenient API
 * for polling key state in game loops.
 *
 * @example
 * ```ts
 * const keyboard = new KeyboardState();
 * keyboard.attach(); // Start listening
 *
 * // In game loop
 * const input = {
 *   moveX: keyboard.isDown("ArrowRight") ? 1 : keyboard.isDown("ArrowLeft") ? -1 : 0,
 *   moveY: keyboard.isDown("ArrowDown") ? 1 : keyboard.isDown("ArrowUp") ? -1 : 0,
 *   fire: keyboard.isDown(" "),
 * };
 *
 * // Cleanup
 * keyboard.detach();
 * ```
 */
export class KeyboardState {
  private readonly keys = new Set<string>();
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private attached = false;

  constructor() {
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.keys.add(e.key);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.key);
  }

  /**
   * Start listening for keyboard events.
   *
   * @param target - The event target to listen on (default: window).
   */
  attach(target: EventTarget = window): void {
    if (this.attached) return;
    this.attached = true;
    target.addEventListener("keydown", this.boundKeyDown as EventListener);
    target.addEventListener("keyup", this.boundKeyUp as EventListener);
  }

  /**
   * Stop listening for keyboard events.
   *
   * @param target - The event target to remove listeners from (default: window).
   */
  detach(target: EventTarget = window): void {
    if (!this.attached) return;
    this.attached = false;
    target.removeEventListener("keydown", this.boundKeyDown as EventListener);
    target.removeEventListener("keyup", this.boundKeyUp as EventListener);
    this.keys.clear();
  }

  /**
   * Check if a key is currently pressed.
   *
   * @param key - The key to check (e.g., "ArrowLeft", "a", " ").
   */
  isDown(key: string): boolean {
    return this.keys.has(key);
  }

  /**
   * Check if any of the given keys are pressed.
   *
   * @param keys - The keys to check.
   */
  isAnyDown(...keys: string[]): boolean {
    return keys.some((k) => this.keys.has(k));
  }

  /**
   * Check if all of the given keys are pressed.
   *
   * @param keys - The keys to check.
   */
  isAllDown(...keys: string[]): boolean {
    return keys.every((k) => this.keys.has(k));
  }

  /**
   * Get all currently pressed keys.
   */
  getPressedKeys(): string[] {
    return Array.from(this.keys);
  }

  /**
   * Clear all pressed keys.
   */
  clear(): void {
    this.keys.clear();
  }
}
