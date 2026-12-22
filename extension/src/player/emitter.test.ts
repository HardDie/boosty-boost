import { describe, expect, it, vi } from "vitest";

import { createEmitter } from "./emitter";

interface Events {
  a: number;
  b: string;
}

describe("createEmitter", () => {
  it("calls listeners of one type until they unsubscribe", () => {
    const emitter = createEmitter<Events>();
    const a = vi.fn();
    const b = vi.fn();
    const off = emitter.on("a", a);
    emitter.on("b", b);
    emitter.emit("a", 1);
    off();
    off();
    emitter.emit("a", 2);
    expect(a).toHaveBeenCalledExactlyOnceWith(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("keeps going when a listener throws", () => {
    const onError = vi.fn();
    const emitter = createEmitter<Events>(onError);
    const next = vi.fn();
    emitter.on("b", () => {
      throw new Error("boom");
    });
    emitter.on("b", next);
    emitter.emit("b", "x");
    expect(next).toHaveBeenCalledWith("x");
    expect(onError).toHaveBeenCalledOnce();
    createEmitter<Events>().on("a", () => {
      throw new Error("ignored");
    });
  });

  it("drops every listener on clear and ignores unknown types", () => {
    const emitter = createEmitter<Events>();
    const a = vi.fn();
    emitter.on("a", a);
    emitter.clear();
    emitter.emit("a", 1);
    emitter.emit("b", "nobody");
    expect(a).not.toHaveBeenCalled();
  });

  it("swallows errors without a handler", () => {
    const emitter = createEmitter<Events>();
    emitter.on("a", () => {
      throw new Error("boom");
    });
    expect(() => {
      emitter.emit("a", 1);
    }).not.toThrow();
  });
});
