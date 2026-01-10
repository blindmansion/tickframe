import { describe, expect, it } from "bun:test";
import {
  WebSocketServerTransport,
  MapConnectionRegistry,
} from "tickframe/server";

// =============================================================================
// MapConnectionRegistry Tests
// =============================================================================

describe("MapConnectionRegistry", () => {
  describe("register/unregister", () => {
    it("registers a connection", () => {
      const registry = new MapConnectionRegistry();
      const send = (_data: Uint8Array | ArrayBuffer) => {};

      registry.register("player1", send);

      expect(registry.has("player1")).toBe(true);
      expect(registry.size).toBe(1);
    });

    it("unregisters a connection", () => {
      const registry = new MapConnectionRegistry();
      const send = (_data: Uint8Array | ArrayBuffer) => {};

      registry.register("player1", send);
      registry.unregister("player1");

      expect(registry.has("player1")).toBe(false);
      expect(registry.size).toBe(0);
    });
  });

  describe("getConnection", () => {
    it("returns the send function for registered player", () => {
      const registry = new MapConnectionRegistry();
      const send = (_data: Uint8Array | ArrayBuffer) => {};

      registry.register("player1", send);

      expect(registry.getConnection("player1")).toBe(send);
    });

    it("returns undefined for unregistered player", () => {
      const registry = new MapConnectionRegistry();

      expect(registry.getConnection("unknown")).toBeUndefined();
    });
  });

  describe("getAllPlayerIds", () => {
    it("returns empty array when no connections", () => {
      const registry = new MapConnectionRegistry();

      expect(registry.getAllPlayerIds()).toEqual([]);
    });

    it("returns all registered player IDs", () => {
      const registry = new MapConnectionRegistry();
      const send = (_data: Uint8Array | ArrayBuffer) => {};

      registry.register("player1", send);
      registry.register("player2", send);
      registry.register("player3", send);

      const ids = registry.getAllPlayerIds();
      expect(ids).toContain("player1");
      expect(ids).toContain("player2");
      expect(ids).toContain("player3");
      expect(ids.length).toBe(3);
    });
  });
});

// =============================================================================
// WebSocketServerTransport Tests
// =============================================================================

describe("WebSocketServerTransport", () => {
  describe("message handling", () => {
    it("dispatches messages to handlers via notifyMessage", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      const received: { playerId: string; data: Uint8Array }[] = [];
      transport.on("message", (playerId, data) => {
        received.push({ playerId, data });
      });

      transport.notifyMessage("player1", new Uint8Array([1, 2, 3]));

      expect(received.length).toBe(1);
      expect(received[0].playerId).toBe("player1");
      expect(Array.from(received[0].data)).toEqual([1, 2, 3]);
    });

    it("dispatches to multiple handlers", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      let count = 0;
      transport.on("message", () => count++);
      transport.on("message", () => count++);

      transport.notifyMessage("player1", new Uint8Array([1]));

      expect(count).toBe(2);
    });

    it("removes handlers with off()", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      let count = 0;
      const handler = () => count++;

      transport.on("message", handler);
      transport.off("message", handler);

      transport.notifyMessage("player1", new Uint8Array([1]));

      expect(count).toBe(0);
    });
  });

  describe("sendTo", () => {
    it("sends data to a specific player", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      const sent: Uint8Array[] = [];
      registry.register("player1", (data) =>
        sent.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );

      transport.sendTo("player1", new Uint8Array([1, 2, 3]));

      expect(sent.length).toBe(1);
      expect(Array.from(sent[0])).toEqual([1, 2, 3]);
    });

    it("does nothing for unregistered player", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      // Should not throw
      transport.sendTo("unknown", new Uint8Array([1, 2, 3]));
    });

    it("converts ArrayBuffer to Uint8Array", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      const sent: Uint8Array[] = [];
      registry.register("player1", (data) =>
        sent.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );

      transport.sendTo("player1", new Uint8Array([4, 5, 6]).buffer);

      expect(sent.length).toBe(1);
      expect(Array.from(sent[0])).toEqual([4, 5, 6]);
    });
  });

  describe("broadcast", () => {
    it("sends data to all connected players", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      const sent1: Uint8Array[] = [];
      const sent2: Uint8Array[] = [];
      const sent3: Uint8Array[] = [];

      registry.register("player1", (data) =>
        sent1.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );
      registry.register("player2", (data) =>
        sent2.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );
      registry.register("player3", (data) =>
        sent3.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );

      transport.broadcast(new Uint8Array([1, 2, 3]));

      expect(sent1.length).toBe(1);
      expect(sent2.length).toBe(1);
      expect(sent3.length).toBe(1);
      expect(Array.from(sent1[0])).toEqual([1, 2, 3]);
      expect(Array.from(sent2[0])).toEqual([1, 2, 3]);
      expect(Array.from(sent3[0])).toEqual([1, 2, 3]);
    });

    it("handles empty registry", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      // Should not throw
      transport.broadcast(new Uint8Array([1, 2, 3]));
    });

    it("converts ArrayBuffer to Uint8Array", () => {
      const registry = new MapConnectionRegistry();
      const transport = new WebSocketServerTransport(registry);

      const sent: Uint8Array[] = [];
      registry.register("player1", (data) =>
        sent.push(data instanceof ArrayBuffer ? new Uint8Array(data) : data)
      );

      transport.broadcast(new Uint8Array([7, 8, 9]).buffer);

      expect(sent.length).toBe(1);
      expect(Array.from(sent[0])).toEqual([7, 8, 9]);
    });
  });
});
