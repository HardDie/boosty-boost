import { describe, expect, it, type Mock, vi } from "vitest";

import type { BoostyResult, VideoSource } from "../boosty/types";
import type { ParityClient } from "../parity/types";
import { createMemoryStore } from "../storage/kv-store";
import { createPositionSaver, createPositionStore } from "../storage/positions";
import { FakeClock } from "../storage/test-clock";
import { createConfig } from "./recovery/config";
import {
  createSession,
  type PlaybackSettings,
  SEEK_SETTLE_MS,
  SETTINGS_SAVE_DELAY_MS,
  type SessionOptions,
  STALL_TICK_MS,
} from "./session";
import { FakeEngine, FakeMedia, FakeNetwork, settle, testVideo } from "./testing";
import type {
  EngineError,
  PlayerLogEntry,
  PlayerState,
  PlayerStats,
  ShowErrorAction,
} from "./types";

const SETTINGS: PlaybackSettings = { playbackRate: 1, quality: "auto", volume: 0.5, muted: true };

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

function netError(status: number, severity = 2, requestType = 1): EngineError {
  return {
    category: 1,
    code: 1001,
    severity,
    data: ["https://vd1.okcdn.ru/?bytes=0-1", status, "", {}, requestType],
  };
}

function setup(overrides: Partial<SessionOptions> = {}) {
  const clock = new FakeClock();
  const engine = new FakeEngine();
  const media = new FakeMedia();
  media.duration = 600;
  const network = new FakeNetwork();
  const parity = parityFake();
  const store = createMemoryStore();
  const positions = createPositionStore({ store, clock });
  const positionSaver = createPositionSaver({ positions, videoId: "v1", clock });
  const saved: Partial<PlaybackSettings>[] = [];
  const fresh = testVideo({ dash: "https://vd2.okcdn.ru/?ct=6&fresh=1" });
  const refresh = vi.fn<() => Promise<BoostyResult<VideoSource>>>(() =>
    Promise.resolve({ ok: true, value: fresh }),
  );
  const session = createSession({
    engine,
    media,
    video: testVideo(),
    refresh,
    clock,
    network,
    settings: SETTINGS,
    saveSettings: (patch) => saved.push(patch),
    startPosition: 0,
    positionSaver,
    parity,
    random: () => 0.5,
    ...overrides,
  });
  const logs: PlayerLogEntry[] = [];
  const errors: ShowErrorAction[] = [];
  const states: PlayerState[] = [];
  const stats: PlayerStats[] = [];
  const cleared: unknown[] = [];
  session.on("log", (entry) => logs.push(entry));
  session.on("error", (action) => errors.push(action));
  session.on("state", (state) => states.push(state));
  session.on("stats", (entry) => stats.push(entry));
  session.on("errorCleared", (value) => cleared.push(value));
  return {
    clock,
    engine,
    media,
    network,
    parity,
    store,
    saved,
    refresh,
    session,
    logs,
    errors,
    states,
    stats,
    cleared,
    fresh,
  };
}

/** Starts and resolves the first load; the media then plays at `at`. */
async function startPlaying(t: ReturnType<typeof setup>, at = 0): Promise<void> {
  t.session.start();
  t.engine.lastLoad?.resolve();
  await settle();
  t.media.fire("playing");
  t.media.advance(0);
  if (at !== 0) {
    t.media.advance(at);
  }
}

describe("createSession: start", () => {
  it("loads nothing before start and applies volume and mute at once", () => {
    const t = setup();
    expect(t.engine.loads).toEqual([]);
    expect(t.media.volume).toBe(0.5);
    expect(t.media.muted).toBe(true);
    expect(t.session.state()).toMatchObject({ started: false, phase: "loading", stream: null });
    expect(t.session.source().dash).toBe(testVideo().dash);
  });

  it("loads DASH at the start position, then plays and pings once", async () => {
    const t = setup({ startPosition: 120, settings: { ...SETTINGS, playbackRate: 1.5 } });
    t.session.start();
    t.session.start();
    expect(t.engine.loads).toHaveLength(1);
    expect(t.engine.lastLoad).toMatchObject({
      url: testVideo().dash,
      startTime: 120,
      mimeType: "application/dash+xml",
    });
    expect(t.session.state()).toMatchObject({ started: true, stream: "dash" });
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.engine.rates).toEqual([1.5]);
    expect(t.parity.onResumeAt).toHaveBeenCalledWith(120);
    expect(t.media.calls).toContain("play");
    expect(t.parity.onPlay).toHaveBeenCalledOnce();
    t.media.fire("playing");
    expect(t.session.state().phase).toBe("playing");
  });

  it("starts from a play event of the media", () => {
    const t = setup();
    t.media.fire("play");
    expect(t.engine.loads).toHaveLength(1);
    expect(t.parity.onPlay).not.toHaveBeenCalled();
  });

  it("reports a post without streams", () => {
    const t = setup({ video: testVideo({ mp4: [] }), streams: [] });
    t.session.start();
    expect(t.engine.loads).toEqual([]);
    expect(t.logs.at(-1)?.message).toMatch(/no playable stream/);
  });

  it("skips streams the post lacks", () => {
    const video = testVideo();
    delete (video as { dash?: string }).dash;
    const t = setup({ video });
    t.session.start();
    expect(t.engine.lastLoad?.mimeType).toBe("application/x-mpegurl");
  });

  it("logs a refused play after load", async () => {
    const t = setup();
    t.media.playError = new Error("NotAllowedError");
    t.session.start();
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.logs.some((entry) => entry.message.includes("Play was refused"))).toBe(true);
  });

  it("goes offline at once when started offline", () => {
    const t = setup();
    t.network.online = false;
    t.session.start();
    expect(t.session.state().phase).toBe("offline");
  });
});

describe("createSession: progress and viewer actions", () => {
  it("holds progress until the start seek lands", async () => {
    const t = setup({ startPosition: 100 });
    t.session.start();
    t.media.advance(0);
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.advance(3);
    expect(t.parity.onProgress).not.toHaveBeenCalled();
    t.media.advance(100.4);
    expect(t.parity.onProgress).toHaveBeenCalledWith(100.4);
    expect(t.session.state().position).toBe(100.4);
  });

  it("releases the hold when the start seek lands elsewhere", async () => {
    const t = setup({ startPosition: 100 });
    t.session.start();
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.advance(95);
    expect(t.parity.onProgress).not.toHaveBeenCalled();
    t.media.fire("seeked");
    expect(t.parity.onProgress).toHaveBeenCalledWith(95);
    t.media.fire("seeked");
    expect(t.parity.onProgress).toHaveBeenCalledOnce();
  });

  it("ignores a non-finite time", async () => {
    const t = setup();
    await startPlaying(t);
    t.media.advance(Number.NaN);
    expect(t.parity.onProgress).toHaveBeenCalledOnce();
    t.media.currentTime = Number.NaN;
    expect(t.session.state().position).toBe(0);
  });

  it("forwards viewer pauses and saves the position", async () => {
    const t = setup();
    await startPlaying(t, 50);
    t.media.pause();
    expect(t.parity.onPause).toHaveBeenCalledOnce();
    expect(t.session.state().phase).toBe("paused");
    await settle();
    expect(t.store.snapshot()["watchPositions"]).toMatchObject({
      entries: { v1: { position: 50 } },
    });
    t.media.paused = false;
    t.media.ended = true;
    t.media.pause();
    expect(t.parity.onPause).toHaveBeenCalledOnce();
    t.media.fire("ended");
    expect(t.parity.onEnded).toHaveBeenCalledOnce();
  });

  it("ignores pause and ended before start", () => {
    const t = setup();
    t.media.fire("pause");
    t.media.fire("ended");
    t.media.fire("seeking");
    expect(t.parity.onPause).not.toHaveBeenCalled();
    expect(t.parity.onEnded).not.toHaveBeenCalled();
  });

  it("merges a burst of seeks into one viewer seek", async () => {
    const t = setup();
    await startPlaying(t, 10);
    t.media.currentTime = 30;
    t.clock.advance(100);
    t.media.currentTime = 80;
    t.media.advance(80);
    t.clock.advance(SEEK_SETTLE_MS);
    expect(t.parity.onSeek).toHaveBeenCalledExactlyOnceWith(10, 80);
    t.media.currentTime = 80.5;
    t.clock.advance(SEEK_SETTLE_MS);
    expect(t.parity.onSeek).toHaveBeenCalledOnce();
  });

  it("sends a pending seek before a pause", async () => {
    const t = setup();
    await startPlaying(t, 10);
    t.media.currentTime = 40;
    t.media.pause();
    expect(t.parity.onSeek).toHaveBeenCalledWith(10, 40);
  });

  it("toggles play, seeks by keys and sets volume", async () => {
    const t = setup();
    t.session.seekBy(10);
    t.session.togglePlay();
    expect(t.engine.loads).toHaveLength(1);
    t.engine.lastLoad?.resolve();
    await settle();
    t.session.togglePlay();
    expect(t.media.paused).toBe(true);
    t.session.togglePlay();
    expect(t.media.paused).toBe(false);
    t.media.playError = new Error("no");
    t.media.paused = true;
    t.session.togglePlay();
    await settle();
    expect(t.logs.at(-1)?.message).toMatch(/Play was refused/);

    t.media.advance(595);
    t.session.seekBy(10);
    expect(t.media.currentTime).toBe(600);
    t.session.seekBy(-1000);
    expect(t.media.currentTime).toBe(0);

    t.session.setVolume(2);
    expect(t.media.volume).toBe(1);
    expect(t.media.muted).toBe(false);
    t.media.muted = true;
    t.session.setVolume(0);
    expect(t.media.muted).toBe(true);
  });

  it("uses the post duration while the media has none", async () => {
    const t = setup();
    t.media.duration = Number.NaN;
    await startPlaying(t, 590);
    t.session.seekBy(30);
    expect(t.media.currentTime).toBe(600);
  });
});

describe("createSession: settings", () => {
  it("saves volume changes once per burst", async () => {
    const t = setup();
    await startPlaying(t);
    t.media.volume = 0.3;
    t.media.fire("volumechange");
    t.media.volume = 0.2;
    t.media.fire("volumechange");
    expect(t.saved).toEqual([]);
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([{ volume: 0.2, muted: true }]);
  });

  it("saves rate changes from the engine and from the API", async () => {
    const t = setup();
    t.session.setRate(9);
    await startPlaying(t);
    expect(t.engine.rates).toEqual([4]);
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([{ playbackRate: 4 }]);
    t.session.setRate(4);
    t.engine.currentRate = 2;
    t.engine.emit({ type: "rate" });
    t.engine.currentRate = 0;
    t.engine.emit({ type: "rate" });
    t.engine.currentRate = 2;
    t.engine.emit({ type: "rate" });
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([{ playbackRate: 4 }, { playbackRate: 2 }]);
  });

  it("applies the saved quality, nearest lower, without saving the pick", async () => {
    const t = setup({ settings: { ...SETTINGS, quality: 900 } });
    await startPlaying(t);
    expect(t.engine.selected).toEqual([720]);
    t.engine.emit({ type: "quality" });
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([]);

    t.engine.selectQuality(360);
    t.engine.emit({ type: "quality" });
    t.engine.auto = true;
    t.engine.emit({ type: "quality" });
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([{ quality: "auto" }]);
    expect(t.logs.some((entry) => entry.message === "Quality set to 360p")).toBe(true);
  });

  it("ignores quality events while loading", async () => {
    const t = setup({ settings: { ...SETTINGS, quality: 720 } });
    t.session.start();
    t.engine.emit({ type: "quality" });
    t.engine.lastLoad?.resolve();
    await settle();
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([]);
    expect(t.engine.selected).toEqual([720]);
  });

  it("turns auto back on and ignores a quality event without an active track", async () => {
    const t = setup();
    t.engine.auto = false;
    await startPlaying(t);
    expect(t.engine.auto).toBe(true);
    t.engine.auto = false;
    t.engine.tracks = t.engine.tracks.map((track) => ({ ...track, active: false }));
    t.engine.emit({ type: "quality" });
    t.clock.advance(SETTINGS_SAVE_DELAY_MS);
    expect(t.saved).toEqual([]);
  });

  it("skips quality selection when the engine has no tracks", async () => {
    const t = setup({ settings: { ...SETTINGS, quality: 720 } });
    t.engine.tracks = [];
    await startPlaying(t);
    expect(t.engine.selected).toEqual([]);
  });
});

describe("createSession: recovery", () => {
  it("retries a fatal network error with a reload at the kept position", async () => {
    const t = setup();
    await startPlaying(t, 42);
    t.engine.emit({ type: "error", error: netError(500) });
    expect(t.session.state().phase).toBe("recovering");
    expect(t.errors.at(-1)?.summary).toMatch(/retrying/);
    t.clock.advance(1000);
    expect(t.engine.loads).toHaveLength(2);
    expect(t.engine.lastLoad?.startTime).toBe(42);
    // Our reload's pause and play are not the viewer's.
    t.media.pause();
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.parity.onPause).not.toHaveBeenCalled();
    expect(t.parity.onPlay).toHaveBeenCalledOnce();
    t.media.fire("playing");
    expect(t.cleared).toHaveLength(1);
    expect(t.session.state().phase).toBe("playing");
  });

  it("logs non-fatal errors only and ignores interruptions and unknown errors", async () => {
    const t = setup();
    await startPlaying(t, 5);
    t.engine.emit({ type: "error", error: netError(500, 1) });
    t.engine.emit({ type: "error", error: { category: 7, code: 7000, severity: 2, data: [] } });
    t.engine.emit({ type: "error", error: { category: 2, code: 2001, severity: 2, data: [] } });
    expect(t.session.state().phase).toBe("playing");
    expect(
      t.logs.some((entry) => entry.message.includes("Ignored engine error shaka 2/2001")),
    ).toBe(true);
  });

  it("handles one error object once, from the event and the rejected load", async () => {
    const t = setup();
    t.session.start();
    const error = netError(500, 2, 0);
    t.engine.emit({ type: "error", error });
    t.engine.lastLoad?.reject(error);
    await settle();
    expect(t.errors).toHaveLength(1);
  });

  it("refreshes links on 403 and reloads with the fresh URL", async () => {
    const t = setup();
    await startPlaying(t, 30);
    t.engine.emit({ type: "error", error: netError(403) });
    expect(t.refresh).toHaveBeenCalledOnce();
    await settle();
    expect(t.engine.lastLoad).toMatchObject({ url: t.fresh.dash, startTime: 30 });
    expect(t.session.source()).toBe(t.fresh);
  });

  it("falls back to another stream when the refreshed post lacks the current one", async () => {
    const t = setup();
    const fresh = testVideo({ dash: "https://vd2/x" });
    delete (fresh as { hls?: string }).hls;
    t.refresh.mockResolvedValue({ ok: true, value: fresh });
    t.session.start();
    t.engine.lastLoad?.reject({ category: 4, code: 4001, severity: 2, data: [] });
    await settle();
    expect(t.session.state().stream).toBe("hls");
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.fire("playing");
    t.engine.emit({ type: "error", error: netError(410) });
    await settle();
    expect(t.session.state().stream).toBe("dash");
    expect(t.engine.lastLoad?.url).toBe("https://vd2/x");
  });

  it("backs off when the link refresh fails", async () => {
    const t = setup();
    t.refresh.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 503, statusText: "" },
    });
    await startPlaying(t, 30);
    t.engine.emit({ type: "error", error: netError(403) });
    await settle();
    expect(t.logs.some((entry) => entry.message.includes("HTTP 503"))).toBe(true);
    expect(t.session.state().phase).toBe("recovering");
  });

  it("reloads on a media error and on a skip", async () => {
    const t = setup({ recovery: createConfig({ mediaSteps: ["recoverMediaError", "skip"] }) });
    await startPlaying(t, 20);
    const media: EngineError = { category: 3, code: 3016, severity: 2, data: [] };
    t.engine.emit({ type: "error", error: media });
    expect(t.engine.loads).toHaveLength(2);
    expect(t.engine.lastLoad?.startTime).toBe(20);
    t.engine.emit({ type: "error", error: { ...media } });
    expect(t.engine.loads).toHaveLength(3);
    expect(t.engine.lastLoad?.startTime).toBe(26);
  });

  it("blames the appending segment, not the play position (roadmap step 22)", async () => {
    const t = setup();
    await startPlaying(t, 2);
    const range = { contentType: "video", start: 20.2, end: 24.2 };
    t.engine.appending = range;
    const media: EngineError = { category: 3, code: 3016, severity: 2, data: [] };
    t.engine.emit({ type: "error", error: media });
    expect(t.engine.lastLoad?.startTime).toBe(2);
    expect(t.errors.at(-1)?.details.segment).toEqual({
      contentType: "video",
      start: 20.2,
      duration: 4,
    });
    t.engine.lastLoad?.resolve();
    await settle();
    t.engine.emit({ type: "error", error: { ...media } });
    expect(t.engine.dropped).toEqual([range]);
    expect(t.engine.lastLoad?.startTime).toBe(2);
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.advance(2);
    t.media.advance(10);
    expect(t.engine.loads).toHaveLength(3);
    t.media.advance(19.8);
    // Shaka still streams: a seek, not a reload, and not a viewer seek.
    expect(t.engine.loads).toHaveLength(3);
    expect(t.media.currentTime).toBeCloseTo(24.2, 6);
    t.media.fire("seeked");
    expect(t.parity.onSeek).not.toHaveBeenCalled();
    expect(t.session.state()).toMatchObject({ phase: "playing" });
    expect(t.errors.at(-1)).toMatchObject({
      nextStep: "skipSegment",
      summary: "Skipped a broken part of the video: 0:20 to 0:24",
    });
  });

  it("blames no segment for non-media errors", async () => {
    const t = setup();
    await startPlaying(t, 2);
    t.engine.appending = { contentType: "video", start: 20.2, end: 24.2 };
    t.engine.emit({ type: "error", error: { category: 5, code: 5000, severity: 2, data: [] } });
    expect(t.errors.at(-1)?.details.segment).toBeUndefined();
  });

  it("swaps codecs as a plain reload", async () => {
    const t = setup({ recovery: createConfig({ mediaSteps: ["swapAudioCodec"] }) });
    await startPlaying(t, 20);
    t.engine.emit({ type: "error", error: { category: 5, code: 5000, severity: 2, data: [] } });
    expect(t.engine.loads).toHaveLength(2);
  });

  it("falls back from DASH to HLS to MP4 before the first play", async () => {
    const t = setup();
    t.session.start();
    t.engine.lastLoad?.reject({ category: 4, code: 4032, severity: 2, data: [] });
    await settle();
    expect(t.engine.lastLoad?.mimeType).toBe("application/x-mpegurl");
    t.engine.lastLoad?.reject({ category: 3, code: 3016, severity: 2, data: [] });
    await settle();
    expect(t.engine.lastLoad).toMatchObject({ mimeType: "video/mp4" });
    t.engine.lastLoad?.reject({ category: 3, code: 3016, severity: 2, data: [] });
    await settle();
    expect(t.engine.loads.slice(0, 3).map((load) => load.startTime)).toEqual([0, 0, 0]);
    expect(t.logs.some((entry) => entry.message.includes("trying mp4"))).toBe(true);
    // Nothing is left to fall back to: the machine takes over.
    expect(t.errors).toHaveLength(1);
  });

  it("ignores stale and interrupted loads", async () => {
    const t = setup();
    await startPlaying(t, 5);
    t.engine.emit({ type: "error", error: { category: 3, code: 3016, severity: 2, data: [] } });
    const reload = t.engine.lastLoad;
    t.engine.emit({ type: "error", error: { category: 3, code: 3016, severity: 2, data: [] } });
    reload?.resolve();
    reload?.reject(new Error("late"));
    await settle();
    t.engine.lastLoad?.reject({ category: 7, code: 7000, severity: 2, data: [] });
    await settle();
    expect(t.errors.filter((e) => e.kind === "network")).toHaveLength(0);
  });

  it("reloads after a stall", async () => {
    const t = setup();
    await startPlaying(t, 5);
    t.clock.advance(12 * STALL_TICK_MS + 1);
    expect(t.engine.loads).toHaveLength(2);
    expect(t.stats.length).toBeGreaterThan(10);
  });

  it("waits for online when offline", async () => {
    const t = setup();
    await startPlaying(t, 5);
    t.network.set(false);
    expect(t.session.state().phase).toBe("offline");
    t.network.set(true);
    expect(t.session.state().phase).toBe("playing");
  });

  it("starts again on Retry", async () => {
    const t = setup({ recovery: createConfig({ maxAttempts: 0 }) });
    await startPlaying(t, 5);
    t.engine.emit({ type: "error", error: netError(500) });
    expect(t.session.state().phase).toBe("failed");
    t.session.retry();
    expect(t.engine.loads).toHaveLength(2);
  });

  it("reloads at the viewer's seek target after a seek without timeupdate", async () => {
    // Chrome sends no timeupdate for a seek into unbuffered video while offline.
    const t = setup();
    await startPlaying(t, 7);
    t.media.currentTime = 1434;
    t.engine.emit({ type: "error", error: netError(0) });
    expect(t.session.state().position).toBe(1434);
    t.clock.advance(1000);
    expect(t.engine.lastLoad?.startTime).toBe(1434);
  });

  it("restarts at the seek target when the network comes back", async () => {
    const t = setup();
    await startPlaying(t, 7);
    t.network.set(false);
    t.media.currentTime = 1434;
    t.engine.emit({ type: "error", error: netError(0) });
    t.network.set(true);
    expect(t.engine.lastLoad?.startTime).toBe(1434);
  });

  it("reloads at the seek target after a stall", async () => {
    const t = setup();
    await startPlaying(t, 7);
    t.media.currentTime = 300;
    t.clock.advance(12 * STALL_TICK_MS + 1);
    expect(t.engine.lastLoad?.startTime).toBe(300);
  });

  it("does not treat a seek as recovered playback", async () => {
    const t = setup();
    await startPlaying(t, 7);
    t.engine.emit({ type: "error", error: netError(500) });
    t.clock.advance(1000);
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.advance(7);
    t.media.currentTime = 200;
    expect(t.session.state().phase).toBe("recovering");
    expect(t.session.state().position).toBe(200);
  });

  it("logs engine stalls, gaps and buffering", async () => {
    const t = setup();
    await startPlaying(t);
    t.engine.emit({ type: "stall" });
    t.engine.emit({ type: "gapJumped" });
    t.engine.emit({ type: "buffering", buffering: true });
    expect(t.session.state().buffering).toBe(true);
    expect(t.logs.map((entry) => entry.message)).toEqual(
      expect.arrayContaining([expect.stringMatching(/stall/), expect.stringMatching(/gap/)]),
    );
  });
});

describe("createSession: stats", () => {
  it("reports seconds buffered ahead", async () => {
    const t = setup();
    await startPlaying(t, 10);
    t.engine.ranges = [
      { start: 0, end: 5 },
      { start: 8, end: 70 },
    ];
    t.clock.advance(STALL_TICK_MS);
    expect(t.stats.at(-1)).toMatchObject({ currentTime: 10, bufferedAhead: 60, height: 360 });
    t.engine.ranges = [];
    t.media.advance(Number.NaN);
    t.clock.advance(STALL_TICK_MS);
    expect(t.stats.at(-1)).toMatchObject({ currentTime: 0, bufferedAhead: 0 });
  });
});

describe("createSession: dispose", () => {
  it("saves, flushes and frees everything once", async () => {
    const t = setup();
    await startPlaying(t, 50);
    t.media.volume = 0.9;
    t.media.fire("volumechange");
    await t.session.dispose();
    await t.session.dispose();
    expect(t.engine.destroyed).toBe(true);
    expect(t.engine.listenerCount).toBe(0);
    expect(t.parity.dispose).toHaveBeenCalledOnce();
    expect(t.saved).toEqual([{ volume: 0.9, muted: true }]);
    expect(t.store.snapshot()["watchPositions"]).toMatchObject({
      entries: { v1: { position: 50 } },
    });
    expect(t.clock.pendingTimers).toBe(0);
    const progressCalls = t.parity.onProgress.mock.calls.length;
    t.media.advance(60);
    t.engine.emit({ type: "error", error: netError(500) });
    expect(t.parity.onProgress).toHaveBeenCalledTimes(progressCalls);
  });

  it("ignores a load that settles after dispose and a failing destroy", async () => {
    const t = setup();
    t.session.start();
    t.engine.destroyError = new Error("gone");
    const load = t.engine.lastLoad;
    t.engine.emit({ type: "error", error: netError(500, 2, 0) });
    await t.session.dispose();
    load?.resolve();
    await settle();
    expect(t.media.calls).not.toContain("play");
    const refreshing = setup();
    await startPlaying(refreshing, 5);
    refreshing.engine.emit({ type: "error", error: netError(403) });
    await refreshing.session.dispose();
    await settle();
    expect(refreshing.engine.loads).toHaveLength(1);
  });

  it("disposes an unstarted session without saving", async () => {
    const t = setup();
    await t.session.dispose();
    expect(t.store.snapshot()["watchPositions"]).toBeUndefined();
  });

  it("works without parity and a position saver", async () => {
    const t = setup({
      positionSaver: undefined,
      parity: undefined,
    } as unknown as Partial<SessionOptions>);
    await startPlaying(t, 50);
    t.media.pause();
    t.media.currentTime = 100;
    t.clock.advance(SEEK_SETTLE_MS);
    t.media.fire("ended");
    await t.session.dispose();
    expect(t.engine.destroyed).toBe(true);
  });
});

describe("createSession: backup server", () => {
  const BACKUP = "vd9.okcdn.ru";
  const withBackup = (): VideoSource => testVideo({ failoverHost: BACKUP });

  function backupSetup(overrides: Partial<SessionOptions> = {}) {
    const t = setup({ video: withBackup(), ...overrides });
    const switches: string[] = [];
    t.session.on("server", (change) => switches.push(`${change.reason}:${change.host}`));
    t.refresh.mockResolvedValue({ ok: true, value: withBackup() });
    return { ...t, switches };
  }

  /** A fatal network error, then the retry timer of attempt `attempt`. */
  async function failAttempt(t: ReturnType<typeof setup>, attempt: number): Promise<void> {
    t.engine.emit({ type: "error", error: netError(500) });
    t.clock.advance(1000 * 2 ** (attempt - 1));
    await settle();
  }

  it("has no server without a failover host", () => {
    const t = setup();
    expect(t.session.server()).toBeNull();
    t.session.setServer("backup");
    expect(t.engine.hostRules).toEqual([]);
  });

  it("reports the main server first", () => {
    const t = backupSetup();
    expect(t.session.server()).toEqual({
      active: "main",
      host: "vd1.okcdn.ru",
      mainHost: "vd1.okcdn.ru",
      backupHost: BACKUP,
      manual: false,
    });
  });

  it("switches to backup when failures go on after the link refresh", async () => {
    const t = backupSetup();
    await startPlaying(t, 42);
    await failAttempt(t, 1);
    await failAttempt(t, 2);
    await failAttempt(t, 3);
    expect(t.refresh).toHaveBeenCalledOnce();
    expect(t.switches).toEqual([]);
    const loads = t.engine.loads.length;
    t.engine.emit({ type: "error", error: netError(500) });
    expect(t.switches).toEqual([`network:${BACKUP}`]);
    expect(t.engine.hostRule).toEqual({ from: ["vd1.okcdn.ru"], to: BACKUP });
    expect(t.logs.some((entry) => entry.message === `Switched to backup server ${BACKUP}`)).toBe(
      true,
    );
    // The machine's own retry reloads; the switch adds no request of its own.
    expect(t.engine.loads).toHaveLength(loads);
    t.clock.advance(8000);
    expect(t.engine.loads).toHaveLength(loads + 1);
    expect(t.engine.lastLoad?.startTime).toBe(42);
    expect(t.session.server()?.active).toBe("backup");
  });

  it("goes back to main on the next link refresh", async () => {
    const t = backupSetup();
    await startPlaying(t, 10);
    for (let attempt = 1; attempt <= 3; attempt++) {
      await failAttempt(t, attempt);
    }
    t.engine.emit({ type: "error", error: netError(500) });
    t.clock.advance(8000);
    t.engine.lastLoad?.resolve();
    await settle();
    t.media.fire("playing");
    t.engine.emit({ type: "error", error: netError(403) });
    await settle();
    expect(t.switches).toEqual([`network:${BACKUP}`, "refresh:vd1.okcdn.ru"]);
    expect(t.engine.hostRule).toEqual({ from: [BACKUP], to: "vd1.okcdn.ru" });
  });

  it("switches by hand, keeps the spot and play state, and stops auto switching", async () => {
    const t = backupSetup();
    await startPlaying(t, 30);
    const loads = t.engine.loads.length;
    t.session.setServer("backup");
    expect(t.switches).toEqual([`manual:${BACKUP}`]);
    expect(t.engine.loads).toHaveLength(loads + 1);
    expect(t.engine.lastLoad?.startTime).toBe(30);
    expect(t.session.server()).toMatchObject({ active: "backup", manual: true });
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.media.paused).toBe(false);
    // A refresh keeps the viewer's choice.
    t.engine.emit({ type: "error", error: netError(403) });
    await settle();
    expect(t.switches).toEqual([`manual:${BACKUP}`]);
    t.session.setServer("backup");
    expect(t.switches).toHaveLength(1);
  });

  it("a paused switch reloads without playing", async () => {
    const t = backupSetup();
    await startPlaying(t, 30);
    t.media.pause();
    t.session.setServer("backup");
    t.engine.lastLoad?.resolve();
    await settle();
    expect(t.media.paused).toBe(true);
  });

  it("a switch before start only moves the host; after a give-up it retries", async () => {
    const t = backupSetup({ recovery: createConfig({ maxAttempts: 1 }) });
    t.session.setServer("backup");
    expect(t.engine.loads).toHaveLength(0);
    expect(t.engine.hostRule?.to).toBe(BACKUP);
    await startPlaying(t, 5);
    t.engine.emit({ type: "error", error: netError(500) });
    t.clock.advance(1000);
    t.engine.emit({ type: "error", error: netError(500) });
    expect(t.session.state().phase).toBe("failed");
    // While recovering or failed no reload of our own; Retry runs for a give-up.
    t.session.setServer("main");
    expect(t.session.state().phase).not.toBe("failed");
  });

  it("does not reload while a retry is pending", async () => {
    const t = backupSetup();
    await startPlaying(t, 5);
    t.engine.emit({ type: "error", error: netError(500) });
    const loads = t.engine.loads.length;
    t.session.setServer("backup");
    expect(t.engine.loads).toHaveLength(loads);
  });

  it("switches on a slow download and shows the server in stats", async () => {
    const t = backupSetup();
    await startPlaying(t, 10);
    t.engine.emit({ type: "buffering", buffering: true });
    const loads = t.engine.loads.length;
    for (let second = 0; second < 25 && t.switches.length === 0; second++) {
      t.media.advance(10 + second * 0.1);
      t.clock.advance(STALL_TICK_MS);
    }
    expect(t.switches).toEqual([`slow:${BACKUP}`]);
    expect(t.engine.loads).toHaveLength(loads + 1);
    expect(t.stats.at(-1)?.server).toMatchObject({ active: "main" });
    t.clock.advance(STALL_TICK_MS);
    expect(t.stats.at(-1)?.server).toMatchObject({ active: "backup", host: BACKUP });
  });

  it("switches when the first load waits too long on the main host", () => {
    const t = backupSetup();
    t.session.start();
    for (let second = 0; second < 25 && t.switches.length === 0; second++) {
      t.clock.advance(STALL_TICK_MS);
    }
    expect(t.switches).toEqual([`slow:${BACKUP}`]);
    expect(t.engine.lastLoad?.startTime).toBe(0);
  });

  it("counts no samples while paused", async () => {
    const t = backupSetup();
    await startPlaying(t, 10);
    t.engine.emit({ type: "buffering", buffering: true });
    t.media.pause();
    for (let second = 0; second < 30; second++) {
      t.clock.advance(STALL_TICK_MS);
    }
    expect(t.switches).toEqual([]);
  });
});
