// @vitest-environment-options {"url": "https://boosty.to/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadFixture } from "../boosty/__fixtures__/load";
import type { FetchFn } from "../boosty/types";
import { DEFAULT_SETTINGS, type Settings } from "../storage/settings";
import { FakeClock } from "../storage/test-clock";
import {
  attachShadowVideo,
  flush,
  POST_URL,
  setUrl,
  stubMedia,
  useFixture,
} from "./__fixtures__/dom";
import { startPage } from "./controller";
import {
  CONTEXT_POLL_MS,
  type ContentLifecycle,
  type ContentRuntime,
  startContentLifecycle,
} from "./lifecycle";
import { HIDDEN_ATTRIBUTE } from "./mount";
import { findPlayerRoots, HOST_ATTRIBUTE } from "./selectors";

/** A fake runtime the test drives by hand. */
function fakeRuntime(initial: Partial<Settings> = {}) {
  let valid = true;
  let changeListener: ((settings: Settings) => void) | undefined;
  let disconnectListener: (() => void) | undefined;
  let resolveLoad: ((settings: Settings) => void) | undefined;
  const loaded = new Promise<Settings>((resolve) => {
    resolveLoad = resolve;
  });
  const unsubscribeChange = vi.fn(() => {
    changeListener = undefined;
  });
  const closePort = vi.fn(() => {
    disconnectListener = undefined;
  });
  const runtime: ContentRuntime = {
    isContextValid: () => valid,
    loadSettings: () => loaded,
    onSettingsChange: (listener) => {
      changeListener = listener;
      return unsubscribeChange;
    },
    connect: (onDisconnect) => {
      disconnectListener = onDisconnect;
      return closePort;
    },
  };
  return {
    runtime,
    unsubscribeChange,
    closePort,
    invalidate: () => {
      valid = false;
    },
    resolve: (settings: Partial<Settings> = initial) => {
      resolveLoad?.({ ...DEFAULT_SETTINGS, ...settings });
    },
    change: (settings: Partial<Settings>) => {
      changeListener?.({ ...DEFAULT_SETTINGS, ...settings });
    },
    disconnect: () => {
      disconnectListener?.();
    },
    hasChangeListener: () => changeListener !== undefined,
  };
}

function fakeFetch() {
  return vi.fn<FetchFn>(() =>
    Promise.resolve(new Response(JSON.stringify(loadFixture("post-public.json")))),
  );
}

let lifecycle: ContentLifecycle | undefined;
let clock: FakeClock;

function start(fake: ReturnType<typeof fakeRuntime>, fetch = fakeFetch()) {
  const startSpy = vi.fn((settings: () => Settings) =>
    startPage({
      document,
      window,
      fetch,
      useOriginalPlayer: () => settings().useOriginalPlayer,
    }),
  );
  lifecycle = startContentLifecycle({ runtime: fake.runtime, start: startSpy, clock });
  return { lifecycle, startSpy };
}

const hosts = () => document.querySelectorAll(`[${HOST_ATTRIBUTE}]`).length;
const hidden = () => document.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`).length;

beforeEach(() => {
  stubMedia();
  clock = new FakeClock();
  setUrl(POST_URL);
  useFixture("post-page.html");
  attachShadowVideo(document);
});

afterEach(() => {
  lifecycle?.teardown();
  lifecycle = undefined;
  document.body.innerHTML = "";
  setUrl("https://boosty.to/");
});

describe("startContentLifecycle", () => {
  it("mounts after the stored settings say enabled", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc } = start(fake);
    expect(hosts()).toBe(0);
    fake.resolve();
    await lc.ready;
    expect(lc.isRunning()).toBe(true);
    expect(hosts()).toBe(1);
    expect(hidden()).toBe(1);
  });

  it("stays idle when stored settings are off", async () => {
    const fake = fakeRuntime({ enabled: false });
    const { lifecycle: lc, startSpy } = start(fake);
    fake.resolve();
    await lc.ready;
    expect(startSpy).not.toHaveBeenCalled();
    expect(hosts()).toBe(0);
  });

  it("turns off and on without a reload", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.resolve();
    await lc.ready;

    fake.change({ enabled: false });
    expect(lc.isRunning()).toBe(false);
    expect(hosts()).toBe(0);
    expect(hidden()).toBe(0);
    const [original] = findPlayerRoots(document);
    expect(original?.getAttribute("style")).toBeNull();

    // Off means off: new DOM changes are not handled.
    document.body.append(document.createElement("div"));
    await flush();
    expect(hosts()).toBe(0);

    fake.change({ enabled: true });
    expect(lc.isRunning()).toBe(true);
    expect(hosts()).toBe(1);
    expect(startSpy).toHaveBeenCalledTimes(2);
  });

  it("is idempotent under rapid toggles", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.resolve();
    await lc.ready;
    for (let i = 0; i < 10; i++) {
      fake.change({ enabled: false });
      fake.change({ enabled: false });
      fake.change({ enabled: true });
      fake.change({ enabled: true });
    }
    fake.change({ enabled: false });
    expect(startSpy).toHaveBeenCalledTimes(11);
    expect(hosts()).toBe(0);
    expect(hidden()).toBe(0);
    fake.change({ enabled: true });
    expect(hosts()).toBe(1);
  });

  it("ignores the initial read when a change came first", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.change({ enabled: false });
    fake.resolve({ enabled: true });
    await lc.ready;
    expect(startSpy).not.toHaveBeenCalled();
    expect(hosts()).toBe(0);
  });

  it("passes the latest settings to the page", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.resolve();
    await lc.ready;
    fake.change({ enabled: true, useOriginalPlayer: true });
    const getter = startSpy.mock.calls[0]?.[0];
    expect(getter?.().useOriginalPlayer).toBe(true);
  });

  it("does nothing when the context is already gone", async () => {
    const fake = fakeRuntime();
    fake.invalidate();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.resolve();
    await lc.ready;
    expect(lc.isTornDown()).toBe(true);
    expect(lc.isRunning()).toBe(false);
    expect(fake.hasChangeListener()).toBe(false);
    expect(startSpy).not.toHaveBeenCalled();
    expect(clock.pendingTimers).toBe(0);
  });

  it("tears down when the port closes with the context lost", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc } = start(fake);
    fake.resolve();
    await lc.ready;
    expect(hosts()).toBe(1);

    fake.invalidate();
    fake.disconnect();
    expect(lc.isTornDown()).toBe(true);
    expect(hosts()).toBe(0);
    expect(hidden()).toBe(0);
    expect(fake.unsubscribeChange).toHaveBeenCalledOnce();
    expect(fake.closePort).toHaveBeenCalledOnce();
    expect(clock.pendingTimers).toBe(0);

    // A late event changes nothing.
    fake.change({ enabled: true });
    expect(hosts()).toBe(0);
  });

  it("keeps running when only the idle worker closed the port", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc } = start(fake);
    fake.resolve();
    await lc.ready;
    fake.disconnect();
    expect(lc.isTornDown()).toBe(false);
    expect(hosts()).toBe(1);
  });

  it("finds a lost context by polling", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc } = start(fake);
    fake.resolve();
    await lc.ready;
    clock.advance(CONTEXT_POLL_MS * 3);
    expect(lc.isTornDown()).toBe(false);
    expect(clock.pendingTimers).toBe(1);

    fake.invalidate();
    clock.advance(CONTEXT_POLL_MS);
    expect(lc.isTornDown()).toBe(true);
    expect(hosts()).toBe(0);
    expect(clock.pendingTimers).toBe(0);
  });

  it("tears down instead of acting on a change after the context is lost", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc } = start(fake);
    fake.resolve();
    await lc.ready;
    fake.invalidate();
    fake.change({ enabled: false });
    expect(lc.isTornDown()).toBe(true);
    expect(hosts()).toBe(0);
  });

  it("does not mount when the context is lost before the read resolves", async () => {
    const fake = fakeRuntime();
    const { lifecycle: lc, startSpy } = start(fake);
    fake.invalidate();
    fake.resolve();
    await lc.ready;
    expect(startSpy).not.toHaveBeenCalled();
    expect(lc.isTornDown()).toBe(true);
  });

  it("swallows errors from cleanup in a dead context and is safe to call twice", async () => {
    const fake = fakeRuntime();
    fake.unsubscribeChange.mockImplementation(() => {
      throw new Error("Extension context invalidated.");
    });
    const { lifecycle: lc } = start(fake);
    fake.resolve();
    await lc.ready;
    expect(() => {
      lc.teardown();
      lc.teardown();
    }).not.toThrow();
    expect(fake.closePort).toHaveBeenCalledOnce();
    expect(hosts()).toBe(0);
  });

  it("cleans up when the port closes while connecting", async () => {
    const fake = fakeRuntime();
    fake.invalidate();
    let calls = 0;
    const runtime: ContentRuntime = {
      ...fake.runtime,
      // Valid for the first check only, then lost during connect.
      isContextValid: () => calls++ === 0,
      connect: (onDisconnect) => {
        onDisconnect();
        return fake.closePort;
      },
    };
    lifecycle = startContentLifecycle({
      runtime,
      start: () => {
        throw new Error("must not start");
      },
      clock,
    });
    fake.resolve();
    await lifecycle.ready;
    expect(lifecycle.isTornDown()).toBe(true);
    expect(fake.unsubscribeChange).toHaveBeenCalledOnce();
    expect(fake.closePort).toHaveBeenCalledOnce();
    expect(clock.pendingTimers).toBe(0);
  });

  it("uses the system clock by default", () => {
    vi.useFakeTimers();
    try {
      const fake = fakeRuntime();
      lifecycle = startContentLifecycle({ runtime: fake.runtime, start: vi.fn() });
      fake.invalidate();
      vi.advanceTimersByTime(CONTEXT_POLL_MS);
      expect(lifecycle.isTornDown()).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
