import { describe, it, expect, beforeEach } from "bun:test";

// =============================================================================
// Basic Assertions
// =============================================================================

describe("basic assertions", () => {
  it("compares primitives", () => {
    expect(1 + 1).toBe(2);
    expect("hello").toBe("hello");
    expect(true).toBe(true);
  });

  it("compares objects with toEqual", () => {
    const obj = { x: 10, y: 20 };
    expect(obj).toEqual({ x: 10, y: 20 });
    expect([1, 2, 3]).toEqual([1, 2, 3]);
  });

  it("checks truthiness", () => {
    expect(1).toBeTruthy();
    expect("").toBeFalsy();
    expect(null).toBeNull();
    expect(undefined).toBeUndefined();
  });

  it("checks numeric comparisons", () => {
    expect(10).toBeGreaterThan(5);
    expect(3).toBeLessThanOrEqual(3);
    expect(0.1 + 0.2).toBeCloseTo(0.3, 10);
  });
});

// =============================================================================
// Working with Arrays
// =============================================================================

describe("array matchers", () => {
  const fruits = ["apple", "banana", "cherry"];

  it("checks array contents", () => {
    expect(fruits).toContain("banana");
    expect(fruits).toHaveLength(3);
  });

  it("checks array structure", () => {
    expect(fruits).toEqual(expect.arrayContaining(["cherry", "apple"]));
  });
});

// =============================================================================
// Async Tests
// =============================================================================

describe("async operations", () => {
  const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it("awaits promises", async () => {
    const result = await Promise.resolve(42);
    expect(result).toBe(42);
  });

  it("handles async/await", async () => {
    await delay(10);
    expect(true).toBe(true);
  });

  it("checks promise resolution", async () => {
    await expect(Promise.resolve("done")).resolves.toBe("done");
  });

  it("checks promise rejection", async () => {
    await expect(Promise.reject(new Error("oops"))).rejects.toThrow("oops");
  });
});

// =============================================================================
// Setup & Teardown
// =============================================================================

describe("with setup/teardown", () => {
  let counter: number;

  beforeEach(() => {
    counter = 0;
  });

  it("starts fresh each test", () => {
    counter += 5;
    expect(counter).toBe(5);
  });

  it("really starts fresh", () => {
    counter += 10;
    expect(counter).toBe(10);
  });
});

// =============================================================================
// Error Handling
// =============================================================================

describe("error handling", () => {
  const explode = () => {
    throw new Error("💥 boom!");
  };

  it("catches thrown errors", () => {
    expect(explode).toThrow();
    expect(explode).toThrow("boom");
    expect(explode).toThrow(/💥/);
  });

  it("checks error types", () => {
    expect(explode).toThrow(Error);
  });
});

// =============================================================================
// Mocking (just showing structure)
// =============================================================================

describe("simple spy example", () => {
  it("tracks function calls", () => {
    const calls: number[] = [];
    const spy = (n: number) => {
      calls.push(n);
      return n * 2;
    };

    expect(spy(5)).toBe(10);
    expect(spy(3)).toBe(6);
    expect(calls).toEqual([5, 3]);
  });
});
