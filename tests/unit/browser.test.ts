import { describe, expect, it } from "bun:test";
import { number, schema, boolean } from "tickframe";
import {
  InputCollector,
  KeyboardState,
  WebSocketClientTransport,
} from "tickframe/browser";

// =============================================================================
// Mock WebSocket for Testing
// =============================================================================

class MockWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;

  readyState = MockWebSocket.CONNECTING;
  binaryType: string = "blob";

  private listeners: Map<string, Set<(event: unknown) => void>> = new Map();
  sentMessages: (Uint8Array | ArrayBuffer)[] = [];

  addEventListener(event: string, handler: (event: unknown) => void): void {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(handler);
  }

  removeEventListener(event: string, handler: (event: unknown) => void): void {
    this.listeners.get(event)?.delete(handler);
  }

  send(data: Uint8Array | ArrayBuffer): void {
    this.sentMessages.push(data);
  }

  close(_code?: number, _reason?: string): void {
    this.readyState = MockWebSocket.CLOSED;
  }

  // Test helpers
  _simulateOpen(): void {
    this.readyState = MockWebSocket.OPEN;
    this._dispatch("open", {});
  }

  _simulateMessage(data: ArrayBuffer): void {
    this._dispatch("message", { data });
  }

  _simulateClose(code = 1000, reason = ""): void {
    this.readyState = MockWebSocket.CLOSED;
    this._dispatch("close", { code, reason });
  }

  _simulateError(): void {
    this._dispatch("error", {});
  }

  _dispatch(event: string, data: unknown): void {
    for (const handler of this.listeners.get(event) ?? []) {
      handler(data);
    }
  }
}

// =============================================================================
// WebSocketClientTransport Tests
// =============================================================================

describe("WebSocketClientTransport", () => {
  describe("construction", () => {
    it("sets binaryType to arraybuffer", () => {
      const ws = new MockWebSocket();
      new WebSocketClientTransport(ws as unknown as WebSocket);
      expect(ws.binaryType).toBe("arraybuffer");
    });
  });

  describe("message handling", () => {
    it("dispatches binary messages to handlers", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const received: Uint8Array[] = [];
      transport.on("message", (data) => received.push(data));

      ws._simulateOpen();
      ws._simulateMessage(new Uint8Array([1, 2, 3]).buffer);

      expect(received.length).toBe(1);
      expect(Array.from(received[0])).toEqual([1, 2, 3]);
    });

    it("dispatches to multiple handlers", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      let count = 0;
      transport.on("message", () => count++);
      transport.on("message", () => count++);

      ws._simulateOpen();
      ws._simulateMessage(new Uint8Array([1]).buffer);

      expect(count).toBe(2);
    });

    it("ignores non-ArrayBuffer messages", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const received: Uint8Array[] = [];
      transport.on("message", (data) => received.push(data));

      ws._simulateOpen();
      // Simulate a text message (string data)
      ws._dispatch("message", { data: "text message" });

      expect(received.length).toBe(0);
    });

    it("removes handlers with off()", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const received: Uint8Array[] = [];
      const handler = (data: Uint8Array) => received.push(data);

      transport.on("message", handler);
      transport.off("message", handler);

      ws._simulateOpen();
      ws._simulateMessage(new Uint8Array([1]).buffer);

      expect(received.length).toBe(0);
    });
  });

  describe("send", () => {
    it("sends data through WebSocket", () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.OPEN;
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      transport.send(new Uint8Array([1, 2, 3]));

      expect(ws.sentMessages.length).toBe(1);
    });

    it("throws if WebSocket is not open", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      expect(() => transport.send(new Uint8Array([1]))).toThrow();
    });
  });

  describe("waitForOpen", () => {
    it("resolves immediately if already open", async () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.OPEN;
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      await transport.waitForOpen(); // Should not hang
    });

    it("resolves when connection opens", async () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const promise = transport.waitForOpen();

      // Simulate open after a delay
      setTimeout(() => ws._simulateOpen(), 10);

      await promise;
      expect(ws.readyState).toBe(MockWebSocket.OPEN);
    });

    it("rejects if already closed", async () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.CLOSED;
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      await expect(transport.waitForOpen()).rejects.toThrow();
    });

    it("rejects on error before open", async () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const promise = transport.waitForOpen();

      setTimeout(() => ws._simulateError(), 10);

      await expect(promise).rejects.toThrow();
    });
  });

  describe("close", () => {
    it("closes the underlying WebSocket", () => {
      const ws = new MockWebSocket();
      ws.readyState = MockWebSocket.OPEN;
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      transport.close();

      expect(ws.readyState).toBe(MockWebSocket.CLOSED);
    });

    it("clears handlers on close", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      const received: Uint8Array[] = [];
      transport.on("message", (data) => received.push(data));

      transport.close();

      // Simulate a message after close (should not dispatch)
      ws._dispatch("message", { data: new Uint8Array([1]).buffer });

      expect(received.length).toBe(0);
    });
  });

  describe("state accessors", () => {
    it("isOpen returns true when WebSocket is open", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      expect(transport.isOpen).toBe(false);

      ws.readyState = MockWebSocket.OPEN;
      expect(transport.isOpen).toBe(true);
    });

    it("readyState reflects WebSocket state", () => {
      const ws = new MockWebSocket();
      const transport = new WebSocketClientTransport(
        ws as unknown as WebSocket
      );

      expect(transport.readyState).toBe(MockWebSocket.CONNECTING);

      ws.readyState = MockWebSocket.OPEN;
      expect(transport.readyState).toBe(MockWebSocket.OPEN);
    });
  });
});

// =============================================================================
// InputCollector Tests
// =============================================================================

describe("InputCollector", () => {
  const inputSchema = schema({
    moveX: number(),
    moveY: number(),
    fire: boolean(),
  });

  const defaultInput = { moveX: 0, moveY: 0, fire: false };

  describe("construction", () => {
    it("starts with the provided initial input", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });
      expect(collector.peek()).toEqual(defaultInput);
    });

    it("starts with custom initial input", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: { moveX: 1, moveY: 0, fire: true },
      });
      expect(collector.peek()).toEqual({ moveX: 1, moveY: 0, fire: true });
    });
  });

  describe("set()", () => {
    it("sets a single field", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);

      expect(collector.peek()).toEqual({ moveX: 1, moveY: 0, fire: false });
    });

    it("accumulates multiple sets", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);
      collector.set("moveY", -1);
      collector.set("fire", true);

      expect(collector.peek()).toEqual({ moveX: 1, moveY: -1, fire: true });
    });

    it("overwrites previous value for same field", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);
      collector.set("moveX", 0);
      collector.set("moveX", -1);

      expect(collector.peek()).toEqual({ moveX: -1, moveY: 0, fire: false });
    });
  });

  describe("update()", () => {
    it("updates multiple fields at once", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.update({ moveX: 1, fire: true });

      expect(collector.peek()).toEqual({ moveX: 1, moveY: 0, fire: true });
    });
  });

  describe("peek()", () => {
    it("returns a clone of current input", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);

      const peeked = collector.peek();
      peeked.moveX = 999;

      // Original should be unchanged
      expect(collector.peek().moveX).toBe(1);
    });

    it("does not reset input", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);

      collector.peek();
      collector.peek();

      expect(collector.peek().moveX).toBe(1);
    });
  });

  describe("flush()", () => {
    it("returns current input and resets", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);
      collector.set("fire", true);

      const flushed = collector.flush();

      expect(flushed).toEqual({ moveX: 1, moveY: 0, fire: true });
      expect(collector.peek()).toEqual(defaultInput);
    });
  });

  describe("reset()", () => {
    it("resets to default input", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
      });

      collector.set("moveX", 1);
      collector.set("fire", true);
      collector.reset();

      expect(collector.peek()).toEqual(defaultInput);
    });
  });

  describe("custom merge function", () => {
    it("uses custom merge for update()", () => {
      const collector = new InputCollector({
        schema: inputSchema,
        initial: defaultInput,
        // Custom merge: take max of moveX
        merge: (current, update) => ({
          ...current,
          ...update,
          moveX: Math.max(current.moveX, update.moveX ?? current.moveX),
        }),
      });

      collector.update({ moveX: 5 });
      collector.update({ moveX: 3 }); // Should not override, 5 > 3

      expect(collector.peek().moveX).toBe(5);
    });
  });
});

// =============================================================================
// KeyboardState Tests
// =============================================================================

describe("KeyboardState", () => {
  // Create a mock event target for testing
  function createMockTarget() {
    const listeners = new Map<string, Set<(e: unknown) => void>>();
    return {
      addEventListener(event: string, handler: (e: unknown) => void) {
        if (!listeners.has(event)) listeners.set(event, new Set());
        listeners.get(event)!.add(handler);
      },
      removeEventListener(event: string, handler: (e: unknown) => void) {
        listeners.get(event)?.delete(handler);
      },
      _dispatch(event: string, data: unknown) {
        for (const h of listeners.get(event) ?? []) h(data);
      },
    };
  }

  describe("attach/detach", () => {
    it("starts not attached", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      target._dispatch("keydown", { key: "a" });

      expect(keyboard.isDown("a")).toBe(false);
    });

    it("tracks keys after attach", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });

      expect(keyboard.isDown("a")).toBe(true);
    });

    it("stops tracking after detach", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });
      keyboard.detach(target as unknown as EventTarget);

      // Key should be cleared on detach
      expect(keyboard.isDown("a")).toBe(false);

      // New keys should not be tracked
      target._dispatch("keydown", { key: "b" });
      expect(keyboard.isDown("b")).toBe(false);
    });
  });

  describe("isDown", () => {
    it("returns false for unpressed keys", () => {
      const keyboard = new KeyboardState();
      expect(keyboard.isDown("a")).toBe(false);
    });

    it("returns true for pressed keys", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "ArrowRight" });

      expect(keyboard.isDown("ArrowRight")).toBe(true);
    });

    it("returns false after key is released", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });
      target._dispatch("keyup", { key: "a" });

      expect(keyboard.isDown("a")).toBe(false);
    });
  });

  describe("isAnyDown", () => {
    it("returns true if any key is pressed", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });

      expect(keyboard.isAnyDown("a", "b", "c")).toBe(true);
    });

    it("returns false if no keys are pressed", () => {
      const keyboard = new KeyboardState();
      expect(keyboard.isAnyDown("a", "b")).toBe(false);
    });
  });

  describe("isAllDown", () => {
    it("returns true if all keys are pressed", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });
      target._dispatch("keydown", { key: "b" });

      expect(keyboard.isAllDown("a", "b")).toBe(true);
    });

    it("returns false if some keys are not pressed", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });

      expect(keyboard.isAllDown("a", "b")).toBe(false);
    });
  });

  describe("getPressedKeys", () => {
    it("returns all pressed keys", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });
      target._dispatch("keydown", { key: "b" });

      const pressed = keyboard.getPressedKeys();
      expect(pressed).toContain("a");
      expect(pressed).toContain("b");
      expect(pressed.length).toBe(2);
    });
  });

  describe("clear", () => {
    it("clears all pressed keys", () => {
      const keyboard = new KeyboardState();
      const target = createMockTarget();

      keyboard.attach(target as unknown as EventTarget);
      target._dispatch("keydown", { key: "a" });
      target._dispatch("keydown", { key: "b" });

      keyboard.clear();

      expect(keyboard.isDown("a")).toBe(false);
      expect(keyboard.isDown("b")).toBe(false);
    });
  });
});
