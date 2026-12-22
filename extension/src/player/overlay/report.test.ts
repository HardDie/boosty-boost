import { describe, expect, it } from "vitest";

import type { PlayerState } from "../types";
import { showError } from "./fixtures";
import { buildReport, formatClock, formatEntry } from "./report";

const STATE: PlayerState = {
  started: true,
  phase: "recovering",
  buffering: true,
  stream: "dash",
  position: 83,
};

describe("formatClock", () => {
  it("prints local wall time with milliseconds", () => {
    expect(formatClock(Date.UTC(2026, 11, 22, 10, 5, 7, 9))).toMatch(/^\d\d:05:07\.009$/);
  });
});

describe("formatEntry", () => {
  it("masks secrets in the message", () => {
    const line = formatEntry({ at: 0, level: "warn", message: "GET https://h/?id=1&sig=abc" });
    expect(line).toMatch(/ WARN {2}GET https:\/\/h\/\?id=1&sig=\*\*\*$/);
  });
});

describe("buildReport", () => {
  it("holds version, video, state, last error and the log", () => {
    const text = buildReport({
      version: "1.2.3",
      videoId: "vid-1",
      page: "https://boosty.to/a/posts/b",
      userAgent: "UA/1",
      now: Date.UTC(2026, 11, 22, 10, 0, 0),
      state: STATE,
      lastError: showError({ details: { httpStatus: 403, host: "vd1.okcdn.ru", retryInMs: 1000 } }),
      log: [
        { at: 1, level: "info", message: "Loading dash at 83.0 s" },
        { at: 2, level: "error", message: "failed ?expires=1&srcIp=10.0.0.1&sig=zz" },
      ],
    });
    expect(text).toContain("Extension: 1.2.3");
    expect(text).toContain("Time: 2026-12-22T10:00:00.000Z");
    expect(text).toContain("Video: vid-1");
    expect(text).toContain("Page: https://boosty.to/a/posts/b");
    expect(text).toContain("Browser: UA/1");
    expect(text).toContain("State: phase recovering, stream dash, position 1:23, buffering");
    expect(text).toContain("Last error: Network lost, retrying in 1 s");
    expect(text).toContain("  HTTP status: 403");
    expect(text).toContain("Recent events (2):");
    expect(text).toContain("failed ?expires=1&srcIp=***&sig=***");
    expect(text).not.toContain("10.0.0.1");
  });

  it("works before the first play and without an error", () => {
    const text = buildReport({
      version: "dev",
      videoId: "v",
      now: 0,
      state: { ...STATE, started: false, buffering: false, stream: null, phase: "loading" },
      log: [],
    });
    expect(text).toContain("State: phase loading, stream none, position 1:23, not started");
    expect(text).not.toContain("Last error");
    expect(text).not.toContain("Page:");
    expect(text).toContain("Recent events (0):");
  });
});
