// @vitest-environment-options {"url": "https://boosty.to/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setUrl } from "./__fixtures__/dom";
import { type UrlWatcher, type UrlWatchTarget, watchUrl } from "./url-watcher";

const START = "https://boosty.to/pixel_devil";

/** Reads a history method without binding it; for identity checks. */
function historyMethod(key: "pushState" | "replaceState"): unknown {
  return Reflect.get(window.history, key);
}

describe("watchUrl", () => {
  let watcher: UrlWatcher | undefined;
  const onChange = vi.fn<(href: string, previous: string) => void>();

  beforeEach(() => {
    setUrl(START);
    onChange.mockReset();
  });

  afterEach(() => {
    watcher?.stop();
    watcher = undefined;
  });

  it("emits after pushState", () => {
    watcher = watchUrl(window, onChange);
    window.history.pushState(null, "", "/pixel_devil/posts/1");
    expect(onChange).toHaveBeenCalledWith("https://boosty.to/pixel_devil/posts/1", START);
  });

  it("emits after replaceState", () => {
    watcher = watchUrl(window, onChange);
    window.history.replaceState(null, "", "/other");
    expect(onChange).toHaveBeenCalledWith("https://boosty.to/other", START);
  });

  it("does not emit when the URL stays the same", () => {
    watcher = watchUrl(window, onChange);
    window.history.replaceState({ a: 1 }, "", START);
    watcher.check();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("emits on popstate and hashchange", () => {
    watcher = watchUrl(window, onChange);
    // Change the URL through the unwrapped prototype method, then fire events.
    History.prototype.replaceState.call(window.history, null, "", "/c");
    window.dispatchEvent(new PopStateEvent("popstate"));
    History.prototype.replaceState.call(window.history, null, "", "/d");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    expect(onChange.mock.calls.map((c) => c[0])).toEqual([
      "https://boosty.to/c",
      "https://boosty.to/d",
    ]);
  });

  it("restores an own history property", () => {
    const own: History["pushState"] = vi.fn();
    Object.defineProperty(window.history, "pushState", {
      value: own,
      configurable: true,
      writable: true,
    });
    watcher = watchUrl(window, onChange);
    window.history.pushState(null, "", "/x");
    expect(own).toHaveBeenCalledOnce();
    watcher.stop();
    expect(historyMethod("pushState")).toBe(own);
    Reflect.deleteProperty(window.history, "pushState");
  });

  it("emits on a manual check after an unseen change", () => {
    watcher = watchUrl(window, onChange);
    History.prototype.pushState.call(window.history, null, "", "/e");
    expect(onChange).not.toHaveBeenCalled();
    watcher.check();
    expect(onChange).toHaveBeenCalledWith("https://boosty.to/e", START);
  });

  it("listens to the Navigation API when present", () => {
    const navigation = new EventTarget();
    const target: UrlWatchTarget = {
      location: window.location,
      history: window.history,
      addEventListener: window.addEventListener.bind(window),
      removeEventListener: window.removeEventListener.bind(window),
      navigation,
    };
    watcher = watchUrl(target, onChange);
    History.prototype.pushState.call(window.history, null, "", "/f");
    navigation.dispatchEvent(new Event("navigatesuccess"));
    expect(onChange).toHaveBeenCalledWith("https://boosty.to/f", START);
    watcher.stop();
    History.prototype.pushState.call(window.history, null, "", "/g");
    navigation.dispatchEvent(new Event("navigatesuccess"));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("restores history methods and goes quiet on stop", () => {
    const push = historyMethod("pushState");
    const replace = historyMethod("replaceState");
    watcher = watchUrl(window, onChange);
    expect(historyMethod("pushState")).not.toBe(push);
    watcher.stop();
    watcher.stop();
    expect(historyMethod("pushState")).toBe(push);
    expect(historyMethod("replaceState")).toBe(replace);
    window.history.pushState(null, "", "/h");
    window.dispatchEvent(new PopStateEvent("popstate"));
    watcher.check();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("keeps a later wrapper installed by someone else", () => {
    const push = historyMethod("pushState");
    const replace = historyMethod("replaceState");
    watcher = watchUrl(window, onChange);
    const otherPush: History["pushState"] = () => undefined;
    const otherReplace: History["replaceState"] = () => undefined;
    window.history.pushState = otherPush;
    window.history.replaceState = otherReplace;
    watcher.stop();
    expect(historyMethod("pushState")).toBe(otherPush);
    expect(historyMethod("replaceState")).toBe(otherReplace);
    Reflect.deleteProperty(window.history, "pushState");
    Reflect.deleteProperty(window.history, "replaceState");
    expect(historyMethod("pushState")).toBe(push);
    expect(historyMethod("replaceState")).toBe(replace);
  });
});
