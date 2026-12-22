import { describe, expect, it } from "vitest";

import {
  downloadFilename,
  FALLBACK_TITLE,
  isSafeMp4Filename,
  MAX_FILENAME_BYTES,
  MAX_TITLE_BYTES,
  sanitizeFilename,
} from "./filename";

const bytes = (text: string): number => new TextEncoder().encode(text).length;

describe("sanitizeFilename", () => {
  it.each([
    ["plain", "My stream", "My stream"],
    ["windows chars", 'a<b>c:d"e/f\\g|h?i*j', "a b c d e f g h i j"],
    ["tilde", "~draft~", "draft"],
    ["control chars", "a\u0000b\u001fc\u007fd", "a b c d"],
    ["format chars", "a\u200bb\u202ec", "a b c"],
    ["newlines and tabs", "line 1\n\tline 2", "line 1 line 2"],
    ["space runs", "a    b", "a b"],
    ["trailing dots and spaces", "title. . ", "title"],
    ["leading dots", "...hidden", "hidden"],
    ["only junk", " ./\\ . ", ""],
    ["cyrillic and emoji", "Большая игра 🎮", "Большая игра 🎮"],
  ])("cleans %s", (_name, input, expected) => {
    expect(sanitizeFilename(input)).toBe(expected);
  });

  it.each(["CON", "con", "NUL", "prn.mp4", "Aux", "COM1", "lpt9.txt"])(
    "prefixes the reserved name %s",
    (name) => {
      expect(sanitizeFilename(name)).toBe(`_${name}`);
    },
  );

  it.each(["CONSOLE", "COM0", "LPT10", "NUL [720p].mp4", "icon"])("keeps %s", (name) => {
    expect(sanitizeFilename(name)).toBe(name);
  });

  it("caps the length in UTF-8 bytes without splitting characters", () => {
    const long = "Ж".repeat(300);
    const out = sanitizeFilename(long);
    expect(bytes(out)).toBeLessThanOrEqual(MAX_FILENAME_BYTES);
    expect(out).toBe("Ж".repeat(MAX_FILENAME_BYTES / 2));
    expect(sanitizeFilename("🎮".repeat(10), 9)).toBe("🎮🎮");
  });

  it("drops trailing spaces left by the cut", () => {
    expect(sanitizeFilename("abc def", 4)).toBe("abc");
  });

  it("is idempotent", () => {
    for (const input of ["a<b>.", " CON ", "Ж".repeat(300), "x . y ~ z"]) {
      const once = sanitizeFilename(input);
      expect(sanitizeFilename(once)).toBe(once);
    }
  });
});

describe("downloadFilename", () => {
  it("names the file after the title and quality", () => {
    expect(downloadFilename("Big game: part 1/2", "720p")).toBe("Big game part 1 2 [720p].mp4");
  });

  it("falls back for an empty title", () => {
    expect(downloadFilename(" ... ", "144p")).toBe(`${FALLBACK_TITLE} [144p].mp4`);
  });

  it("keeps the quality and extension for a long title", () => {
    const name = downloadFilename("Ж".repeat(500), "2160p");
    expect(name.endsWith(" [2160p].mp4")).toBe(true);
    expect(bytes(name)).toBeLessThanOrEqual(MAX_TITLE_BYTES + bytes(" [2160p].mp4"));
    expect(isSafeMp4Filename(name)).toBe(true);
  });
});

describe("isSafeMp4Filename", () => {
  it.each([
    ["video [720p].mp4", true],
    ["video.MP4", true],
    ["", false],
    [".mp4", false],
    ["video.exe", false],
    ["../video.mp4", false],
    ["dir/video.mp4", false],
    ["CON.mp4", false],
    ["video .mp4 ", false],
  ])("%s → %s", (name, expected) => {
    expect(isSafeMp4Filename(name)).toBe(expected);
  });
});
