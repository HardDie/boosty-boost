import { describe, expect, it, vi } from "vitest";

import { shakaConfig } from "../parity/policy";
import type { RangeRequest } from "./request-filter";
import {
  createShakaEngine,
  roundFrameRate,
  type ShakaEventLike,
  type ShakaPlayerLike,
  type ShakaRequestContextLike,
  type ShakaResponseLike,
  type ShakaVideoTrackLike,
} from "./shaka-engine";
import type { EngineEvent } from "./types";

class FakeShaka implements ShakaPlayerLike {
  readonly configs: object[] = [];
  abr = true;
  rate = 1;
  tracks: ShakaVideoTrackLike[] = [
    { height: 360, width: 640, bandwidth: 800, active: true },
    { height: 720, width: 1280, bandwidth: 2000, active: false },
    { height: 720, width: 1280, bandwidth: 3000, active: false },
    { height: null, width: null, bandwidth: 1, active: false },
  ];
  filter: ((type: number, request: RangeRequest) => void) | undefined;
  responseFilter:
    | ((type: number, response: ShakaResponseLike, context?: ShakaRequestContextLike) => void)
    | undefined;
  readonly listeners = new Map<string, Set<(event: ShakaEventLike) => void>>();
  networking = true;
  readonly load = vi.fn(() => Promise.resolve("loaded"));
  readonly destroy = vi.fn(() => Promise.resolve());
  readonly selectVideoTrack = vi.fn();
  readonly trickPlay = vi.fn((rate: number) => {
    this.rate = rate;
  });

  configure(config: object): boolean {
    this.configs.push(config);
    const abr = (config as { abr?: { enabled?: boolean } }).abr;
    if (abr?.enabled !== undefined) {
      this.abr = abr.enabled;
    }
    return true;
  }

  getConfiguration() {
    return { abr: { enabled: this.abr } };
  }

  getVideoTracks(): ShakaVideoTrackLike[] {
    return this.tracks;
  }

  getPlaybackRate(): number {
    return this.rate;
  }

  getStats() {
    return { estimatedBandwidth: 5, streamBandwidth: 4, width: 640, height: 360, extra: 1 };
  }

  getBufferedInfo() {
    return { total: [{ start: 0, end: 10 }] };
  }

  addEventListener(type: string, listener: (event: ShakaEventLike) => void): void {
    let set = this.listeners.get(type);
    if (set === undefined) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: ShakaEventLike) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  getNetworkingEngine() {
    if (!this.networking) {
      return null;
    }
    return {
      registerRequestFilter: (filter: (type: number, request: RangeRequest) => void) => {
        this.filter = filter;
      },
      registerResponseFilter: (
        filter: (
          type: number,
          response: ShakaResponseLike,
          context?: ShakaRequestContextLike,
        ) => void,
      ) => {
        this.responseFilter = filter;
      },
    };
  }

  fire(event: ShakaEventLike): void {
    for (const listener of this.listeners.get(event.type) ?? []) {
      listener(event);
    }
  }
}

describe("createShakaEngine", () => {
  it("configures the player and rewrites byte ranges", () => {
    const shaka = new FakeShaka();
    createShakaEngine(shaka, shakaConfig());
    expect(shaka.configs[0]).toEqual(shakaConfig());
    const request: RangeRequest = { uris: ["https://h/?a=1"], headers: { Range: "bytes=0-9" } };
    shaka.filter?.(1, request);
    expect(request).toEqual({ uris: ["https://h/?a=1&bytes=0-9"], headers: {} });
  });

  it("sends requests to the host the session picks", () => {
    const shaka = new FakeShaka();
    const engine = createShakaEngine(shaka, shakaConfig());
    const send = (uri: string): RangeRequest => {
      const request: RangeRequest = { uris: [uri], headers: { Range: "bytes=0-9" } };
      shaka.filter?.(1, request);
      return request;
    };
    expect(send("https://main/?a=1").uris).toEqual(["https://main/?a=1&bytes=0-9"]);
    engine.setHostRule?.({ from: ["main"], to: "backup" });
    expect(send("https://main/?a=1").uris).toEqual(["https://backup/?a=1&bytes=0-9"]);
    expect(send("https://other/?a=1").uris).toEqual(["https://other/?a=1&bytes=0-9"]);
    engine.setHostRule?.(null);
    expect(send("https://main/?a=1").uris).toEqual(["https://main/?a=1&bytes=0-9"]);
  });

  it("works without a networking engine", () => {
    const shaka = new FakeShaka();
    shaka.networking = false;
    expect(() => createShakaEngine(shaka, shakaConfig())).not.toThrow();
  });

  it("loads, destroys and reports numbers", async () => {
    const shaka = new FakeShaka();
    const engine = createShakaEngine(shaka, shakaConfig());
    await expect(
      engine.load("https://h/dash", 12, "application/dash+xml"),
    ).resolves.toBeUndefined();
    expect(shaka.load).toHaveBeenCalledWith("https://h/dash", 12, "application/dash+xml");
    expect(engine.stats()).toEqual({
      estimatedBandwidth: 5,
      streamBandwidth: 4,
      width: 640,
      height: 360,
    });
    expect(engine.buffered()).toEqual([{ start: 0, end: 10 }]);
    await engine.destroy();
    expect(shaka.destroy).toHaveBeenCalledOnce();
  });

  it("adds the rounded frame rate of the active track", () => {
    const shaka = new FakeShaka();
    shaka.tracks = [
      { height: 360, width: 640, bandwidth: 800, active: false, frameRate: 29.97 },
      { height: 720, width: 1280, bandwidth: 2000, active: true, frameRate: 59.94 },
    ];
    const engine = createShakaEngine(shaka, shakaConfig());
    expect(engine.stats().frameRate).toBe(60);
    shaka.tracks = shaka.tracks.map((track) => ({ ...track, active: !track.active }));
    expect(engine.stats().frameRate).toBe(30);
  });

  it("omits an unknown frame rate", () => {
    const shaka = new FakeShaka();
    expect(engine(shaka)).not.toHaveProperty("frameRate");
    shaka.tracks = [{ height: 720, width: 1280, bandwidth: 2000, active: true, frameRate: null }];
    expect(engine(shaka)).not.toHaveProperty("frameRate");
    shaka.tracks = [];
    expect(engine(shaka)).not.toHaveProperty("frameRate");

    function engine(fake: FakeShaka) {
      return createShakaEngine(fake, shakaConfig()).stats();
    }
  });

  it.each([
    [29.97, 30],
    [59.94, 60],
    [23.976, 24],
    [25, 25],
    [null, undefined],
    [undefined, undefined],
    [0, undefined],
    [Number.NaN, undefined],
  ])("rounds the frame rate %s to %s", (input, expected) => {
    expect(roundFrameRate(input)).toBe(expected);
  });

  it("lists one quality per height", () => {
    const engine = createShakaEngine(new FakeShaka(), shakaConfig());
    expect(engine.qualities()).toEqual([
      { height: 360, width: 640, bandwidth: 800, active: true },
      { height: 720, width: 1280, bandwidth: 3000, active: false },
    ]);
  });

  it("switches between auto and a locked quality", () => {
    const shaka = new FakeShaka();
    const engine = createShakaEngine(shaka, shakaConfig());
    expect(engine.isAutoQuality()).toBe(true);
    expect(engine.selectQuality(1080)).toBe(false);
    expect(engine.selectQuality(720)).toBe(true);
    expect(engine.isAutoQuality()).toBe(false);
    expect(shaka.selectVideoTrack).toHaveBeenCalledWith(shaka.tracks[2], true);
    shaka.tracks = shaka.tracks.map((track) => ({ ...track, active: track.bandwidth === 2000 }));
    engine.selectQuality(720);
    expect(shaka.selectVideoTrack).toHaveBeenLastCalledWith(shaka.tracks[1], true);
    engine.setAutoQuality();
    expect(engine.isAutoQuality()).toBe(true);
  });

  it("reads and sets the rate through trick play", () => {
    const shaka = new FakeShaka();
    const engine = createShakaEngine(shaka, shakaConfig());
    engine.setRate(2);
    expect(shaka.trickPlay).toHaveBeenCalledWith(2, false);
    expect(engine.rate()).toBe(2);
  });

  it("maps Shaka events and unsubscribes", () => {
    const shaka = new FakeShaka();
    const engine = createShakaEngine(shaka, shakaConfig());
    const events: EngineEvent[] = [];
    const off = engine.subscribe((event) => events.push(event));
    const error = { category: 1, code: 1001, severity: 2, data: [] };
    shaka.fire({ type: "error", detail: error });
    shaka.fire({ type: "error", detail: "not an error" });
    shaka.fire({ type: "buffering", buffering: true });
    shaka.fire({ type: "buffering" });
    shaka.fire({ type: "stalldetected" });
    shaka.fire({ type: "gapjumped" });
    shaka.fire({ type: "variantchanged" });
    shaka.fire({ type: "abrstatuschanged" });
    shaka.fire({ type: "ratechange" });
    expect(events).toEqual([
      { type: "error", error },
      { type: "buffering", buffering: true },
      { type: "buffering", buffering: false },
      { type: "stall" },
      { type: "gapJumped" },
      { type: "quality" },
      { type: "quality" },
      { type: "rate" },
    ]);
    off();
    off();
    shaka.fire({ type: "stalldetected" });
    expect(events).toHaveLength(8);
  });

  describe("segment ranges (roadmap step 22)", () => {
    function context(contentType: string, start: number, end: number): ShakaRequestContextLike {
      return {
        stream: { type: contentType },
        segment: { getStartTime: () => start, getEndTime: () => end },
      };
    }

    function respond(shaka: FakeShaka, ctx?: ShakaRequestContextLike): ShakaResponseLike {
      const response: ShakaResponseLike = { data: new Uint8Array([1, 2, 3]) };
      shaka.responseFilter?.(1, response, ctx);
      return response;
    }

    it("reports the oldest segment whose append has not finished", () => {
      const shaka = new FakeShaka();
      const engine = createShakaEngine(shaka, shakaConfig());
      expect(engine.appendingSegment?.()).toBeUndefined();
      respond(shaka, context("audio", 16.2, 20.2));
      respond(shaka, context("video", 20.2, 24.2));
      expect(engine.appendingSegment?.()).toEqual({ contentType: "audio", start: 16.2, end: 20.2 });
      shaka.fire({ type: "segmentappended", start: 16.2, contentType: "audio" });
      expect(engine.appendingSegment?.()).toEqual({ contentType: "video", start: 20.2, end: 24.2 });
      // Another type or start leaves it; the same start clears it.
      shaka.fire({ type: "segmentappended", start: 16.2, contentType: "video" });
      shaka.fire({ type: "segmentappended", start: 20.2, contentType: "audio" });
      shaka.fire({ type: "segmentappended" });
      expect(engine.appendingSegment?.()).toEqual({ contentType: "video", start: 20.2, end: 24.2 });
      shaka.fire({ type: "segmentappended", start: 20.2, contentType: "video" });
      expect(engine.appendingSegment?.()).toBeUndefined();
    });

    it("keeps the newest fetch per type and forgets all on load", async () => {
      const shaka = new FakeShaka();
      const engine = createShakaEngine(shaka, shakaConfig());
      respond(shaka, context("video", 0, 4));
      respond(shaka, context("video", 4, 8));
      expect(engine.appendingSegment?.()).toEqual({ contentType: "video", start: 4, end: 8 });
      await engine.load("https://h/dash", 0, "application/dash+xml");
      expect(engine.appendingSegment?.()).toBeUndefined();
    });

    it("ignores init segments and responses without context", () => {
      const shaka = new FakeShaka();
      const engine = createShakaEngine(shaka, shakaConfig());
      respond(shaka);
      respond(shaka, { stream: { type: "video" } });
      respond(shaka, { segment: { getStartTime: () => 0, getEndTime: () => 4 } });
      expect(engine.appendingSegment?.()).toBeUndefined();
    });

    it("replaces a dropped range with no bytes", () => {
      const shaka = new FakeShaka();
      const engine = createShakaEngine(shaka, shakaConfig());
      const range = { contentType: "video", start: 20.2, end: 24.2 };
      engine.dropSegment?.(range);
      engine.dropSegment?.(range);
      const dropped = respond(shaka, context("video", 20.2, 24.2));
      expect(dropped.data.byteLength).toBe(0);
      expect(engine.appendingSegment?.()).toBeUndefined();
      expect(respond(shaka, context("audio", 20.2, 24.2)).data.byteLength).toBe(3);
      expect(respond(shaka, context("video", 24.2, 28.2)).data.byteLength).toBe(3);
    });
  });
});
