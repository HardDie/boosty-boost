import { describe, expect, it } from "vitest";

import { createParityClient } from "./client";
import { decodeStats, TEST_VIDEO, testDeps, testViewer } from "./testing";

function setup(options = {}) {
  const deps = testDeps();
  const client = createParityClient(TEST_VIDEO, testViewer(), deps, options);
  const puts = () => deps.calls.filter((c) => c.method === "PUT").map((c) => c.body);
  const posts = () => deps.calls.filter((c) => c.method === "POST").map((c) => decodeStats(c.body));
  return { deps, client, puts, posts };
}

describe("createParityClient", () => {
  it("sends the timecode and a batched start on first play", () => {
    const { deps, client, puts, posts } = setup();
    client.onProgress(0);
    client.onPlay();
    expect(puts()).toEqual(["time_code=0"]);
    deps.clock.advance(1000);
    const batch = posts()[0] as { action: string }[];
    expect(batch.map((i) => i.action)).toEqual(["VIDEO_RESUMED", "VIDEO_STARTED"]);
  });

  it("routes pause, seek and end to both trackers", () => {
    const { deps, client, puts, posts } = setup();
    client.onPlay();
    deps.clock.advance(1000);
    client.onProgress(4);
    client.onPause();
    deps.clock.advance(3000);
    client.onSeek(4, 380);
    client.onProgress(380);
    deps.clock.advance(3000);
    client.onEnded();
    deps.clock.advance(1000);
    expect(puts()).toEqual(["time_code=0", "time_code=4", "time_code=380"]);
    const actions = posts()
      .flatMap((p) => (Array.isArray(p) ? p : [p]) as { action: string }[])
      .map((i) => i.action);
    expect(actions).toEqual([
      "VIDEO_RESUMED",
      "VIDEO_STARTED",
      "VIDEO_PAUSED",
      "VIDEO_REWOUND",
      "VIDEO_PROGRESS",
      "VIDEO_ENDED",
    ]);
  });

  it("starts a resume at the resume point without a ping", () => {
    const { deps, client, puts, posts } = setup();
    client.onResumeAt(Number.NaN);
    client.onResumeAt(1500);
    expect(puts()).toEqual([]);
    client.onPlay();
    expect(puts()).toEqual(["time_code=1500"]);
    client.onProgress(1500.3);
    deps.clock.advance(1000);
    const batch = posts()[0] as { action: string; data2: string }[];
    expect(batch.map((i) => `${i.action} ${i.data2}`)).toEqual([
      "VIDEO_RESUMED 1500",
      "VIDEO_STARTED 2869",
      "VIDEO_PROGRESS 1500.3",
    ]);
    expect(puts()).toEqual(["time_code=1500"]);
    client.dispose();
    client.onResumeAt(10);
  });

  it("ignores non-finite progress", () => {
    const { deps, client, posts } = setup();
    client.onProgress(Number.NaN);
    client.onProgress(Number.POSITIVE_INFINITY);
    deps.clock.advance(5000);
    expect(posts()).toEqual([]);
  });

  it("flushes queued stats as a beacon", () => {
    const { deps, client } = setup();
    client.onPlay();
    client.flush();
    expect(deps.beacons).toHaveLength(1);
    deps.clock.advance(1000);
    expect(deps.calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("saves, flushes and goes quiet on dispose", () => {
    const { deps, client, puts } = setup();
    client.onPlay();
    client.onProgress(33);
    client.dispose();
    expect(puts()).toEqual(["time_code=0", "time_code=33"]);
    expect(deps.beacons).toHaveLength(1);
    expect(deps.clock.pendingTimers).toBe(0);
    client.onPlay();
    client.onProgress(40);
    client.onPause();
    client.onSeek(40, 50);
    client.onEnded();
    client.dispose();
    deps.clock.advance(120_000);
    expect(deps.calls).toHaveLength(2);
    expect(deps.beacons).toHaveLength(1);
  });

  it("can turn off timecode saving and stats", () => {
    const { deps, client } = setup({ saveTimecode: false, sendStats: false });
    client.onPlay();
    client.onProgress(20);
    client.onSeek(20, 30);
    client.onPause();
    client.onEnded();
    deps.clock.advance(120_000);
    client.dispose();
    expect(deps.calls).toHaveLength(0);
    expect(deps.beacons).toHaveLength(0);
  });

  it("passes custom timecode rules", () => {
    const { deps, client, puts } = setup({
      timecodeRules: {
        intervalMs: 1000,
        startThresholdSec: 10,
        deferredDelayMs: 1,
        thresholdDelayMs: 1,
      },
    });
    client.onPlay();
    client.onProgress(2);
    deps.clock.advance(1000);
    expect(puts()).toEqual(["time_code=0", "time_code=2"]);
  });
});
