import { describe, expect, it, vi } from "vitest";

import type { BoostyResult, VideoSource } from "../../boosty/types";
import type { DownloadRequester } from "./client";
import { startDownload } from "./flow";

const FRESH: VideoSource = {
  id: "v1",
  title: "",
  duration: 10,
  timeCode: 0,
  mp4: [
    { quality: "tiny", height: 144, url: "https://vd1.okcdn.ru/fresh-144" },
    { quality: "high", height: 720, url: "https://vd1.okcdn.ru/fresh-720" },
  ],
};

function deps(result: BoostyResult<VideoSource>, reply = { ok: true, downloadId: 1 } as const) {
  return {
    refresh: vi.fn(() => Promise.resolve(result)),
    request: vi.fn<DownloadRequester>(() => Promise.resolve(reply)),
    title: "Big game: 1/2",
  };
}

describe("startDownload", () => {
  it("refreshes, then requests the fresh link once", async () => {
    const d = deps({ ok: true, value: FRESH });
    await expect(startDownload("tiny", d)).resolves.toEqual({
      ok: true,
      filename: "Big game 1 2 [144p].mp4",
    });
    expect(d.refresh).toHaveBeenCalledTimes(1);
    expect(d.request).toHaveBeenCalledTimes(1);
    expect(d.request).toHaveBeenCalledWith({
      url: "https://vd1.okcdn.ru/fresh-144",
      filename: "Big game 1 2 [144p].mp4",
    });
  });

  it("stops when the refresh fails", async () => {
    const d = deps({ ok: false, error: { kind: "http", status: 503, statusText: "Busy" } });
    await expect(startDownload("tiny", d)).resolves.toEqual({
      ok: false,
      error: "Fresh link failed: HTTP 503 Busy",
    });
    expect(d.request).not.toHaveBeenCalled();
  });

  it("stops when the quality is gone", async () => {
    const d = deps({ ok: true, value: FRESH });
    await expect(startDownload("ultra_hd", d)).resolves.toEqual({
      ok: false,
      error: "This quality is no longer available",
    });
    expect(d.request).not.toHaveBeenCalled();
  });

  it("passes on a refused download", async () => {
    const d = {
      ...deps({ ok: true, value: FRESH }),
      request: vi.fn<DownloadRequester>(() =>
        Promise.resolve({ ok: false, error: "Download refused: unsafe file name" }),
      ),
    };
    await expect(startDownload("high", d)).resolves.toEqual({
      ok: false,
      error: "Download refused: unsafe file name",
    });
  });
});
