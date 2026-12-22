import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { loadFixture } from "../boosty/__fixtures__/load";
import type { FetchFn } from "../boosty/types";
import { POST_ID, VIDEO_ID } from "../page/__fixtures__/dom";
import type { RenderOptions } from "../page/types";
import type { ParityClient, ParityVideo } from "../parity/types";
import { createMemoryStore } from "../storage/kv-store";
import { createPositionStore, POSITIONS_KEY } from "../storage/positions";
import { DEFAULT_SETTINGS } from "../storage/settings";
import { FakeClock } from "../storage/test-clock";
import { createPlayerRenderer, type PlayerDeps, type PlayerHandle } from "./mount-player";
import { FakeEngine, FakeNetwork, settle } from "./testing";

const TARGET = { blog: "pixel_devil", postId: POST_ID, videoId: VIDEO_ID };

function post(edit: (block: Record<string, unknown>) => void = () => undefined): unknown {
  const value = loadFixture("post-public.json") as { data: Record<string, unknown>[] };
  for (const block of value.data) {
    if (block["type"] === "ok_video") {
      edit(block);
    }
  }
  return value;
}

function parityFake(): { [K in keyof ParityClient]: Mock<ParityClient[K]> } {
  return {
    onResumeAt: vi.fn(),
    onPlay: vi.fn(),
    onProgress: vi.fn(),
    onPause: vi.fn(),
    onSeek: vi.fn(),
    onEnded: vi.fn(),
    flush: vi.fn(),
    dispose: vi.fn(),
  };
}

function setup(
  options: {
    body?: unknown;
    status?: number;
    positions?: Record<string, unknown>;
    startAt?: number;
    getAccessToken?: () => string | null;
  } = {},
) {
  const engine = new FakeEngine();
  const create = vi.fn(() => engine);
  const store = createMemoryStore(options.positions ?? {});
  const clock = new FakeClock();
  const parity = parityFake();
  const parityFactory = vi.fn<(video: ParityVideo) => ParityClient>(() => parity);
  const saved: unknown[] = [];
  const handles: PlayerHandle[] = [];
  const fetch = vi.fn<FetchFn>(() =>
    Promise.resolve(
      new Response(JSON.stringify(options.body ?? post()), { status: options.status ?? 200 }),
    ),
  );
  const deps: PlayerDeps = {
    engine: { css: ".engine{}", create },
    settings: () => ({ ...DEFAULT_SETTINGS, volume: 0.4 }),
    saveSettings: (patch) => saved.push(patch),
    positions: createPositionStore({ store, clock }),
    network: new FakeNetwork(),
    parity: parityFactory,
    clock,
    onPlayer: (handle) => handles.push(handle),
  };
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const abort = new AbortController();
  const onUseOriginal = vi.fn();
  const render = createPlayerRenderer(deps);
  const renderOptions: RenderOptions = {
    target: TARGET,
    fetch,
    signal: abort.signal,
    onUseOriginal,
    onKeepOriginal: vi.fn(),
    ...(options.startAt === undefined ? {} : { startAt: options.startAt }),
    ...(options.getAccessToken === undefined ? {} : { getAccessToken: options.getAccessToken }),
  };
  return {
    engine,
    create,
    store,
    clock,
    parity,
    parityFactory,
    saved,
    handles,
    fetch,
    shadow,
    abort,
    onUseOriginal,
    run: () => render(shadow, renderOptions) as Promise<void>,
  };
}

function press(target: Element, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

beforeEach(() => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    this.dispatchEvent(new Event("play"));
    return Promise.resolve();
  });
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("createPlayerRenderer", () => {
  it("replaces the loading view with the player", async () => {
    const t = setup();
    const done = t.run();
    expect(t.shadow.querySelector(".status")?.textContent).toBe("Loading…");
    await done;
    const [handle] = t.handles;
    expect(handle).toBeDefined();
    expect(t.shadow.querySelector("style")?.textContent).toContain(".engine{}");
    expect(t.shadow.querySelector(".bb-cover-title")?.textContent).toMatch(/^Большая/);
    const video = t.shadow.querySelector("video");
    expect(video?.poster).toMatch(/^https:\/\/images\.boosty\.to\//);
    expect(video?.volume).toBe(0.4);
    expect(handle?.root.contains(video ?? null)).toBe(true);
    expect(handle?.slots.overlay.dataset["slot"]).toBe("overlay");
    expect(handle?.slots.actions.dataset["slot"]).toBe("actions");
    expect(handle?.slots.stats.dataset["slot"]).toBe("stats");
    expect(t.create).toHaveBeenCalledWith({ container: handle?.root, video });
    expect(t.parityFactory).toHaveBeenCalledWith({
      videoId: VIDEO_ID,
      postId: POST_ID,
      blog: "pixel_devil",
      duration: 2869,
      vid: "17156004063885",
    });
    expect(t.engine.loads).toEqual([]);
  });

  it("switches to the backup server from the bar and shows a toast", async () => {
    const t = setup();
    await t.run();
    const button = t.shadow.querySelector<HTMLButtonElement>(".bb-server");
    expect(button?.textContent).toBe("Server: Main");
    button?.click();
    expect(button?.textContent).toBe("Server: Backup");
    expect(t.engine.hostRule).toEqual({ from: ["vd549.okcdn.ru"], to: "vd363.okcdn.ru" });
    expect(t.shadow.querySelector(".bb-toast")?.textContent).toContain(
      "Using backup server vd363.okcdn.ru",
    );
    t.abort.abort();
    expect(t.shadow.querySelector(".bb-server")).toBeNull();
  });

  it("has no server button without a backup host", async () => {
    const t = setup({ body: post((block) => delete block["failoverHost"]) });
    await t.run();
    expect(t.shadow.querySelector(".bb-server")).toBeNull();
  });

  it("starts at the saved position on the play button", async () => {
    const t = setup({
      positions: {
        [POSITIONS_KEY]: {
          schemaVersion: 1,
          entries: { [VIDEO_ID]: { position: 300, duration: 2869, updatedAt: 1 } },
        },
      },
    });
    await t.run();
    const cover = t.shadow.querySelector<HTMLElement>(".bb-cover");
    t.shadow.querySelector<HTMLButtonElement>(".bb-start")?.click();
    expect(t.engine.lastLoad).toMatchObject({ startTime: 300, mimeType: "application/dash+xml" });
    expect(cover?.hidden).toBe(true);
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.parity.onResumeAt).toHaveBeenCalledWith(300);
    expect(t.parity.onPlay).toHaveBeenCalledOnce();
  });

  it("falls back to Boosty's saved time code", async () => {
    const t = setup({ body: post((block) => (block["timeCode"] = 600)) });
    await t.run();
    t.handles[0]?.session.start();
    expect(t.engine.lastLoad?.startTime).toBe(600);
  });

  it("handles shortcuts inside the player box", async () => {
    const t = setup();
    await t.run();
    const handle = t.handles[0];
    if (handle === undefined) {
      throw new Error("no player");
    }
    const requestFullscreen = vi.fn(() => Promise.resolve());
    handle.root.requestFullscreen = requestFullscreen;
    const exitFullscreen = vi.fn(() => Promise.resolve());
    Object.defineProperty(document, "exitFullscreen", {
      configurable: true,
      value: exitFullscreen,
    });
    press(handle.root, "k");
    expect(t.engine.loads).toHaveLength(1);
    t.engine.lastLoad?.resolve();
    await settle();
    press(handle.root, "ArrowUp");
    expect(handle.media.volume).toBe(0.45);
    press(handle.root, "m");
    expect(handle.media.muted).toBe(true);
    press(handle.root, ">");
    expect(t.engine.rates).toEqual([1.25]);
    press(handle.root, "ArrowRight");
    press(handle.root, "f");
    expect(requestFullscreen).toHaveBeenCalledOnce();
    Object.defineProperty(document, "fullscreenElement", {
      configurable: true,
      value: handle.root,
    });
    press(handle.root, "f");
    expect(exitFullscreen).toHaveBeenCalledOnce();
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null });
    handle.root.dispatchEvent(new Event("pointerdown"));
    expect(t.shadow.activeElement).toBe(handle.root);
  });

  it("shows errors on the overlay and clears them", async () => {
    const t = setup();
    await t.run();
    t.handles[0]?.session.start();
    t.engine.lastLoad?.resolve();
    await settle();
    const box = t.shadow.querySelector<HTMLElement>(".bb-slot-overlay .bb-error");
    t.engine.emit({
      type: "error",
      error: { category: 1, code: 1001, severity: 2, data: ["https://h/", 500, "", {}, 1] },
    });
    expect(box?.hidden).toBe(false);
    expect(box?.textContent).toMatch(/retrying in/);
    expect(box?.hasAttribute("data-fatal")).toBe(false);
    t.clock.advance(2000);
    t.engine.lastLoad?.resolve();
    await settle();
    t.handles[0]?.media.dispatchEvent(new Event("playing"));
    expect(box?.hidden).toBe(true);
  });

  it("marks fatal errors", async () => {
    const t = setup();
    await t.run();
    t.handles[0]?.session.start();
    t.engine.lastLoad?.reject({ category: 1, code: 1002, severity: 2, data: [] });
    await settle();
    for (let i = 0; i < 12; i++) {
      t.clock.advance(31_000);
      t.engine.lastLoad?.reject({ category: 1, code: 1002, severity: 2, data: [] });
      await settle();
    }
    const box = t.shadow.querySelector<HTMLElement>(".bb-error");
    expect(box?.hasAttribute("data-fatal")).toBe(true);
    expect(box?.textContent).toMatch(/Press Retry/);
    const loads = t.engine.loads.length;
    box?.querySelector<HTMLButtonElement>(".bb-retry")?.click();
    expect(box?.hidden).toBe(true);
    expect(t.engine.loads.length).toBe(loads + 1);
  });

  it("switches to Boosty's player from the button", async () => {
    const t = setup();
    await t.run();
    t.shadow.querySelector<HTMLButtonElement>(".bb-original")?.click();
    expect(t.onUseOriginal).toHaveBeenCalledOnce();
  });

  it("hands our position to Boosty's player (UC-08 1a)", async () => {
    const t = setup();
    await t.run();
    const media = t.handles[0]?.media;
    if (media === undefined) {
      throw new Error("no player");
    }
    media.currentTime = 42;
    t.shadow.querySelector<HTMLButtonElement>(".bb-original")?.click();
    expect(t.onUseOriginal).toHaveBeenCalledWith(42);
  });

  it("starts at the original player's position ahead of the saved one", async () => {
    const t = setup({
      startAt: 77,
      positions: {
        [POSITIONS_KEY]: {
          schemaVersion: 1,
          entries: { [VIDEO_ID]: { position: 300, duration: 2869, updatedAt: 1 } },
        },
      },
    });
    await t.run();
    t.handles[0]?.session.start();
    expect(t.engine.lastLoad?.startTime).toBe(77);
  });

  it("ignores a start position past the end", async () => {
    const t = setup({ startAt: 5000, body: post((block) => (block["timeCode"] = 600)) });
    await t.run();
    t.handles[0]?.session.start();
    expect(t.engine.lastLoad?.startTime).toBe(600);
  });

  it("flushes on page hide and refetches sources on demand", async () => {
    const t = setup();
    await t.run();
    window.dispatchEvent(new Event("pagehide"));
    expect(t.parity.flush).toHaveBeenCalledOnce();
    const fresh = await t.handles[0]?.refreshSource();
    expect(fresh?.ok).toBe(true);
    expect(t.fetch).toHaveBeenCalledTimes(2);
  });

  it("sends the viewer's token for fresh links (downloads, refresh)", async () => {
    const tokens = ["fake-a", "fake-b"];
    const t = setup({ getAccessToken: () => tokens.shift() ?? null });
    await t.run();
    await t.handles[0]?.refreshSource();
    const auth = t.fetch.mock.calls.map(
      ([, init]) => (init?.headers as Record<string, string> | undefined)?.["Authorization"],
    );
    expect(auth).toEqual(["Bearer fake-a", "Bearer fake-b"]);
  });

  it("fills the stats line and saves its toggle", async () => {
    const t = setup();
    await t.run();
    t.handles[0]?.session.start();
    t.clock.advance(3000);
    const slot = t.handles[0]?.slots.stats;
    expect(slot?.querySelector(".bb-stats-quality")?.textContent).toBe("360p · 1.0 Mbit/s");
    expect(slot?.querySelector(".bb-health")?.textContent).toBe("✓ Good");
    const root = t.handles[0]?.root;
    if (root !== undefined) {
      press(root, "i");
    }
    expect(t.saved).toContainEqual({ showStats: false });
  });

  it("frees everything on abort", async () => {
    const t = setup();
    await t.run();
    t.handles[0]?.session.start();
    t.abort.abort();
    await settle();
    expect(t.engine.destroyed).toBe(true);
    expect(t.parity.dispose).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event("pagehide"));
    expect(t.parity.flush).not.toHaveBeenCalled();
  });

  it("builds nothing when the post fails or the mount went away", async () => {
    const failed = setup({ status: 404 });
    await failed.run();
    expect(failed.create).not.toHaveBeenCalled();

    const early = setup();
    const done = early.run();
    early.abort.abort();
    await done;
    expect(early.create).not.toHaveBeenCalled();

    const during = setup();
    const running = during.run();
    // The post fetch resolves first; abort while the resume point loads.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    during.abort.abort();
    await running;
    expect(during.create).not.toHaveBeenCalled();
  });

  it("works without parity and without a preview", async () => {
    const t = setup({ body: post((block) => (block["preview"] = "")) });
    const deps: PlayerDeps = {
      engine: { css: "", create: () => t.engine },
      settings: () => DEFAULT_SETTINGS,
      saveSettings: () => undefined,
      positions: createPositionStore({ store: createMemoryStore() }),
      network: new FakeNetwork(),
      onError: vi.fn(),
    };
    await createPlayerRenderer(deps)(t.shadow, {
      target: TARGET,
      fetch: t.fetch,
      signal: t.abort.signal,
      onUseOriginal: vi.fn(),
      onKeepOriginal: vi.fn(),
      apiBase: "https://api.boosty.to",
    });
    expect(t.shadow.querySelector("video")?.hasAttribute("poster")).toBe(false);
    t.abort.abort();
  });
});
