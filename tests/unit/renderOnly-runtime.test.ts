import { describe, it, expect } from "bun:test";
import { schema, number, map } from "tickframe";
import { restoreNonOwned } from "tickframe/simulation/reconciliation";
import { ClientRuntime } from "tickframe/runtime/client";
import type { ClientTransport } from "tickframe/network/transport";
import { MessageType, writeGameHeader, GAME_MESSAGE_HEADER_SIZE } from "tickframe/network/messages";
import { DEFAULT_RUNTIME_OPTIONS } from "tickframe/runtime/types";

class FakeClientTransport implements ClientTransport {
  private handlers = new Set<(data: Uint8Array) => void>();

  send(_data: Uint8Array | ArrayBuffer): void {
    // No-op for this test suite.
  }

  on(_event: "message", handler: (data: Uint8Array) => void): void {
    this.handlers.add(handler);
  }

  off(_event: "message", handler: (data: Uint8Array) => void): void {
    this.handlers.delete(handler);
  }

  emit(data: Uint8Array): void {
    for (const h of this.handlers) h(data);
  }
}

describe("renderOnly runtime behavior", () => {
  it("persists renderOnly primitive mutations frame-to-frame via doRender()", () => {
    const stateSchema = schema({
      x: number(),
      anim: number().renderOnly(),
    });

    const inputSchema = schema({});

    const transport = new FakeClientTransport();

    const runtime = new ClientRuntime({
      schema: stateSchema,
      inputSchema,
      config: {},
      playerId: "p1",
      renderContext: null,
      transport,
      options: DEFAULT_RUNTIME_OPTIONS,
      applyInput() {},
      tick() {},
      render(_playerId, state) {
        state.anim += 1;
      },
    });

    // Initialize with a STATE message.
    const initial = { x: 0, anim: 0 };
    const payloadSize = stateSchema.calcSize(initial);
    const bytes = new Uint8Array(GAME_MESSAGE_HEADER_SIZE + payloadSize);
    const view = new DataView(bytes.buffer);
    writeGameHeader(view, MessageType.STATE, 0, 0);
    stateSchema.encode(initial, view, bytes, GAME_MESSAGE_HEADER_SIZE);
    transport.emit(bytes);

    expect(runtime.isReady).toBe(true);
    expect(runtime.getState()!.anim).toBe(0);

    runtime.doRender(0.5);
    runtime.doRender(0.5);
    runtime.doRender(0.5);

    expect(runtime.getState()!.anim).toBe(3);
  });

  it("restoreNonOwned preserves renderOnly fields for non-owned entries", () => {
    const playerSchema = schema({
      x: number(),
      anim: number().renderOnly(),
    });

    const gameSchema = schema({
      players: map(playerSchema).predict(), // keys are owners
    });

    const target = {
      players: new Map([
        ["p2", { x: 1, anim: 99 }], // non-owned entry with local render state
      ]),
    };

    const source = {
      players: new Map([
        ["p2", { x: 123, anim: 0 }], // server state should NOT overwrite anim
      ]),
    };

    restoreNonOwned({
      schema: gameSchema,
      target,
      source,
      playerId: "p1",
    });

    expect(target.players.get("p2")).toEqual({ x: 123, anim: 99 });
  });
});

