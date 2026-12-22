import { describe, expect, it } from "vitest";

import { DOWNLOAD_MESSAGE_TYPE, isDownloadRequest, isDownloadResponse } from "./protocol";

describe("isDownloadRequest", () => {
  it("accepts a request", () => {
    expect(isDownloadRequest({ type: DOWNLOAD_MESSAGE_TYPE, url: "u", filename: "f" })).toBe(true);
  });

  it.each([
    null,
    "text",
    { type: "other", url: "u", filename: "f" },
    { type: DOWNLOAD_MESSAGE_TYPE, url: 1, filename: "f" },
    { type: DOWNLOAD_MESSAGE_TYPE, url: "u" },
  ])("rejects %j", (value) => {
    expect(isDownloadRequest(value)).toBe(false);
  });
});

describe("isDownloadResponse", () => {
  it.each([
    [{ ok: true, downloadId: 3 }, true],
    [{ ok: false, error: "x" }, true],
    [{ ok: true }, false],
    [{ ok: false }, false],
    [{ ok: "yes", error: "x" }, false],
    [undefined, false],
  ])("%j → %s", (value, expected) => {
    expect(isDownloadResponse(value)).toBe(expected);
  });
});
