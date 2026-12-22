import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { TEST_VIDEO, testViewer } from "./testing";
import type { ClientInfoItem } from "./types";
import {
  BOOSTY_APP_VERSION,
  clientInfoItem,
  progressBucket,
  VideoStatsTracker,
} from "./video-stats";

function setup(video = TEST_VIDEO) {
  const items: ClientInfoItem[] = [];
  const tracker = new VideoStatsTracker(video, testViewer(), (item) => items.push(item));
  return { items, tracker, actions: () => items.map((i) => i.action) };
}

describe("clientInfoItem", () => {
  it("matches the sanitized capture", () => {
    const fixture: unknown = JSON.parse(
      readFileSync(join(import.meta.dirname, "__fixtures__", "client-info-started.json"), "utf8"),
    );
    const { items, tracker } = setup();
    tracker.play();
    expect(items).toEqual(fixture);
  });

  it("adds data3 only when given", () => {
    const item = clientInfoItem(
      "VIDEO_REWOUND",
      { data2: "1", data3: "2" },
      TEST_VIDEO,
      testViewer(),
    );
    expect(item.data3).toBe("2");
    expect(item.app_version).toBe(BOOSTY_APP_VERSION);
    const plain = clientInfoItem("VIDEO_PAUSED", { data2: "1" }, TEST_VIDEO, testViewer());
    expect(plain).not.toHaveProperty("data3");
  });

  it("sends an empty data1 without vid and the user id when signed in", () => {
    const noVid = {
      videoId: TEST_VIDEO.videoId,
      postId: TEST_VIDEO.postId,
      blog: TEST_VIDEO.blog,
      duration: TEST_VIDEO.duration,
    };
    const item = clientInfoItem("VIDEO_PAUSED", { data2: "1" }, noVid, testViewer({ userId: 7 }));
    expect(item.data1).toBe("");
    expect(item.user_id).toBe(7);
    expect(item.email).toBeNull();
  });
});

describe("progressBucket", () => {
  it("rounds to the nearest 10 %", () => {
    expect(progressBucket(380.39, 2869)).toBe(10);
    expect(progressBucket(100, 2869)).toBe(0);
    expect(progressBucket(2869, 2869)).toBe(100);
  });

  it("is 0 without a duration", () => {
    expect(progressBucket(10, 0)).toBe(0);
    expect(progressBucket(10, Number.NaN)).toBe(0);
  });
});

describe("VideoStatsTracker", () => {
  it("sends STARTED only once", () => {
    const { tracker, actions } = setup();
    tracker.play();
    tracker.pause();
    tracker.play();
    expect(actions()).toEqual(["VIDEO_RESUMED", "VIDEO_STARTED", "VIDEO_PAUSED", "VIDEO_RESUMED"]);
  });

  it("reports the last time on pause, resume and end", () => {
    const { items, tracker } = setup();
    tracker.play();
    tracker.progress(12.5);
    tracker.pause();
    tracker.play();
    tracker.ended();
    expect(items.filter((i) => i.action !== "VIDEO_STARTED").map((i) => i.data2)).toEqual([
      "0",
      "12.5",
      "12.5",
      "12.5",
    ]);
  });

  it("reports seeks with from and to", () => {
    const { items, tracker } = setup();
    tracker.seek(80.2, 380.39);
    expect(items[0]).toMatchObject({ action: "VIDEO_REWOUND", data2: "80.2", data3: "380.39" });
  });

  it("reports each new 10 % bucket once", () => {
    const { items, tracker } = setup({ ...TEST_VIDEO, duration: 100 });
    for (const t of [1, 4, 5, 6, 14, 15, 3, 16, 96]) {
      tracker.progress(t);
    }
    const progress = items.filter((i) => i.action === "VIDEO_PROGRESS");
    expect(progress.map((i) => [i.data2, i.data3])).toEqual([
      ["5", "10"],
      ["15", "20"],
      ["96", "100"],
    ]);
  });
});
