import { describe, expect, it } from "vitest";

import { formatBitrate, formatQuality, formatSeconds, UNKNOWN_TEXT } from "./format";

describe("formatBitrate", () => {
  it.each([
    [Number.NaN, UNKNOWN_TEXT],
    [0, UNKNOWN_TEXT],
    [-5, UNKNOWN_TEXT],
    [Number.POSITIVE_INFINITY, UNKNOWN_TEXT],
    [200, "1 kbit/s"],
    [850_000, "850 kbit/s"],
    [999_400, "999 kbit/s"],
    [1_000_000, "1.0 Mbit/s"],
    [4_230_000, "4.2 Mbit/s"],
  ])("%s → %s", (input, text) => {
    expect(formatBitrate(input)).toBe(text);
  });
});

describe("formatSeconds", () => {
  it.each([
    [Number.NaN, "0 s"],
    [0, "0 s"],
    [-1, "0 s"],
    [3.26, "3.3 s"],
    [9.94, "9.9 s"],
    [12.4, "12 s"],
    [59.6, "60 s"],
  ])("%s → %s", (input, text) => {
    expect(formatSeconds(input)).toBe(text);
  });
});

describe("formatQuality", () => {
  it("joins the height and the bitrate", () => {
    expect(formatQuality(720, 1_900_000)).toBe("720p · 1.9 Mbit/s");
  });

  it("drops an unknown height", () => {
    expect(formatQuality(0, 1_900_000)).toBe("1.9 Mbit/s");
    expect(formatQuality(Number.NaN, Number.NaN)).toBe(UNKNOWN_TEXT);
  });

  it.each([
    [720, 60, "720p60 · 1.9 Mbit/s"],
    [2160, 60, "2160p60 · 1.9 Mbit/s"],
    [1080, 50, "1080p50 · 1.9 Mbit/s"],
    [480, 30, "480p · 1.9 Mbit/s"],
    [360, 25, "360p · 1.9 Mbit/s"],
    [720, undefined, "720p · 1.9 Mbit/s"],
    [720, Number.NaN, "720p · 1.9 Mbit/s"],
  ])("shows %ip at %s fps as %s", (height, frameRate, expected) => {
    expect(formatQuality(height, 1_900_000, frameRate)).toBe(expected);
  });

  it("drops the frame rate with an unknown height", () => {
    expect(formatQuality(0, 1_900_000, 60)).toBe("1.9 Mbit/s");
  });
});
