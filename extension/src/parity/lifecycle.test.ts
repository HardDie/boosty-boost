import { describe, expect, it, vi } from "vitest";

import { bindPageLifecycle } from "./lifecycle";

function fakeDoc(state: DocumentVisibilityState) {
  const target = new EventTarget();
  return {
    visibilityState: state,
    addEventListener: target.addEventListener.bind(target),
    removeEventListener: target.removeEventListener.bind(target),
    fire: (type: string) => target.dispatchEvent(new Event(type)),
  };
}

describe("bindPageLifecycle", () => {
  it("flushes when the page hides", () => {
    const flush = vi.fn();
    const doc = fakeDoc("hidden");
    const win = fakeDoc("visible");
    bindPageLifecycle({ flush }, doc, win);
    doc.fire("visibilitychange");
    win.fire("pagehide");
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it("ignores visibility changes to visible", () => {
    const flush = vi.fn();
    const doc = fakeDoc("visible");
    bindPageLifecycle({ flush }, doc, fakeDoc("visible"));
    doc.fire("visibilitychange");
    expect(flush).not.toHaveBeenCalled();
  });

  it("removes its listeners", () => {
    const flush = vi.fn();
    const doc = fakeDoc("hidden");
    const win = fakeDoc("visible");
    const unbind = bindPageLifecycle({ flush }, doc, win);
    unbind();
    doc.fire("visibilitychange");
    win.fire("pagehide");
    expect(flush).not.toHaveBeenCalled();
  });
});
