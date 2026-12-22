import { describe, expect, it } from "vitest";

import {
  describeNextStep,
  formatDelay,
  formatDetails,
  formatLogLine,
  formatTime,
  summarize,
} from "./messages";
import type { ErrorDetails, ErrorKind, NextStep, RecoveryEvent } from "./types";

function report(kind: ErrorKind, nextStep: NextStep, details: Partial<ErrorDetails> = {}) {
  return { kind, nextStep, fatal: nextStep === "giveUp", details: { position: 754, ...details } };
}

describe("formatTime", () => {
  it.each([
    [0, "0:00"],
    [5.9, "0:05"],
    [65, "1:05"],
    [754, "12:34"],
    [3600, "1:00:00"],
    [3725, "1:02:05"],
    [-3, "0:00"],
    [Number.NaN, "0:00"],
    [Number.POSITIVE_INFINITY, "0:00"],
  ])("%f -> %s", (seconds, expected) => {
    expect(formatTime(seconds)).toBe(expected);
  });
});

describe("formatDelay", () => {
  it.each([
    [0, "0 s"],
    [1, "1 s"],
    [3999, "4 s"],
    [4000, "4 s"],
    [-5, "0 s"],
  ])("%i ms -> %s", (ms, expected) => {
    expect(formatDelay(ms)).toBe(expected);
  });
});

describe("summarize", () => {
  const retry = { attempt: 3, maxAttempts: 10, retryInMs: 4000 };

  it.each([
    [report("network", "retry", retry), "Network lost, retrying in 4 s (attempt 3 of 10)"],
    [report("network", "retry"), "Network lost, retrying now"],
    [
      report("network", "refreshLinks", { attempt: 3, maxAttempts: 10 }),
      "Network lost, getting fresh video links (attempt 3 of 10)",
    ],
    [
      report("network", "giveUp", { attempt: 10, maxAttempts: 10 }),
      "Network lost: could not load the video after 10 attempts. Press Retry to try again.",
    ],
    [
      report("manifest", "retry", retry),
      "Could not load the video playlist, retrying in 4 s (attempt 3 of 10)",
    ],
    [report("expiredLink", "refreshLinks"), "Video link expired, getting fresh video links"],
    [
      report("expiredLink", "giveUp"),
      "Video link expired: could not load the video. Press Retry to try again.",
    ],
    [
      report("stall", "reloadSource", { attempt: 1, maxAttempts: 10 }),
      "Playback stalled at 12:34, reloading the stream (attempt 1 of 10)",
    ],
    [
      report("stall", "giveUp", { attempt: 10 }),
      "Playback is stuck at 12:34 after 10 attempts. Press Retry to try again.",
    ],
    [
      report("offline", "waitForNetwork"),
      "You are offline. Playback resumes when the network is back.",
    ],
    [report("media", "recoverMedia"), "Video decode error at 12:34, recovering"],
    [report("media", "retry"), "Video decode error at 12:34, recovering"],
    [report("media", "refreshLinks"), "Video decode error at 12:34, recovering"],
    [report("media", "waitForNetwork"), "Video decode error at 12:34, recovering"],
    [report("media", "reloadSource"), "Video decode error at 12:34 again, reloading the stream"],
    [
      report("media", "skipSegment", { skipTo: 760 }),
      "Skipped a broken part of the video: 12:34 to 12:40",
    ],
    [report("media", "skipSegment"), "Skipped a broken part of the video: 12:34 to 12:34"],
    [
      report("media", "giveUp", { attempt: 10 }),
      "The video keeps failing to decode at 12:34 after 10 attempts. Press Retry to try again.",
    ],
  ])("%o", (input, expected) => {
    expect(summarize(input)).toBe(expected);
  });
});

describe("describeNextStep", () => {
  it.each<[NextStep, string]>([
    ["retry", "retry"],
    ["refreshLinks", "refresh links"],
    ["reloadSource", "reload the stream"],
    ["recoverMedia", "recover the decoder"],
    ["skipSegment", "skip the broken segment"],
    ["waitForNetwork", "wait for the network"],
    ["giveUp", "give up"],
  ])("%s -> %s", (step, expected) => {
    expect(describeNextStep(step)).toBe(expected);
  });
});

describe("formatDetails", () => {
  it("lists only kind, position and next step when nothing else is known", () => {
    expect(formatDetails(report("offline", "waitForNetwork"))).toEqual([
      "Kind: offline",
      "Position: 12:34",
      "Next step: wait for the network",
    ]);
  });

  it("lists every known field", () => {
    const full = report("network", "retry", {
      httpStatus: 503,
      host: "vd1.okcdn.ru",
      segment: { index: 42, start: 750, duration: 6 },
      detail: "fragLoadError",
      attempt: 2,
      maxAttempts: 10,
    });
    expect(formatDetails(full)).toEqual([
      "Kind: network",
      "Position: 12:34",
      "HTTP status: 503",
      "Host: vd1.okcdn.ru",
      "Segment: #42 at 12:30 (6 s)",
      "Detail: fragLoadError",
      "Attempt: 2 of 10",
      "Next step: retry",
    ]);
  });

  it("names the segment by type when it has no number", () => {
    const details = { segment: { contentType: "video", start: 20.2, duration: 4 } };
    expect(formatDetails(report("media", "skipSegment", details))).toContain(
      "Segment: video at 0:20 (4 s)",
    );
    const both = { segment: { contentType: "audio", index: 5, start: 20, duration: 4 } };
    expect(formatDetails(report("media", "skipSegment", both))).toContain(
      "Segment: audio #5 at 0:20 (4 s)",
    );
  });

  it("skips the attempt line without a maximum", () => {
    expect(formatDetails(report("stall", "giveUp", { attempt: 3 }))).not.toContain("Attempt");
  });
});

describe("formatLogLine", () => {
  it.each<[RecoveryEvent, string]>([
    [
      { type: "networkError", kind: "segment", fatal: true, httpStatus: 503 },
      "fatal network error (segment) HTTP 503",
    ],
    [
      { type: "networkError", kind: "manifest", fatal: false },
      "non-fatal network error (manifest)",
    ],
    [{ type: "mediaError", fatal: true, position: 65 }, "fatal media error at 1:05"],
    [{ type: "mediaError", fatal: false, position: 0 }, "non-fatal media error at 0:00"],
    [
      {
        type: "mediaError",
        fatal: true,
        position: 2,
        segment: { contentType: "video", start: 20.2, duration: 4 },
      },
      "fatal media error at 0:02, segment video at 0:20 (4 s)",
    ],
    [{ type: "retryTimerFired", timerId: 7 }, "retry timer 7 fired"],
    [{ type: "linksRefreshFailed", reason: "HTTP 500" }, "link refresh failed: HTTP 500"],
    [{ type: "linksRefreshFailed" }, "link refresh failed"],
    [{ type: "progress", currentTime: 61 }, "progress 1:01"],
    [{ type: "seek", position: 1434 }, "seek to 23:54"],
    [{ type: "loaded" }, "loaded"],
    [{ type: "playing" }, "playing"],
    [{ type: "play" }, "play"],
    [{ type: "pause" }, "pause"],
    [{ type: "stallTick" }, "stallTick"],
    [{ type: "offline" }, "offline"],
    [{ type: "online" }, "online"],
    [{ type: "linksRefreshed" }, "linksRefreshed"],
    [{ type: "userRetry" }, "userRetry"],
  ])("%o", (event, text) => {
    expect(formatLogLine(event, "playing", "playing")).toBe(`${text} [playing]`);
  });

  it("shows a phase change", () => {
    expect(formatLogLine({ type: "offline" }, "playing", "offline")).toBe(
      "offline [playing -> offline]",
    );
  });
});
