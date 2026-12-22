import { describe, expect, it } from "vitest";

import type { VideoSource } from "../boosty/types";
import { REQUEST_POLICY } from "../parity/policy";
import { STREAM_MIME, streamOf, streamOrder } from "./streams";

const VIDEO: VideoSource = {
  id: "v",
  title: "t",
  duration: 100,
  timeCode: 0,
  dash: "https://cdn/dash",
  hls: "https://cdn/hls",
  mp4: [
    { quality: "low", height: 360, url: "https://cdn/360" },
    { quality: "high", height: 720, url: "https://cdn/720" },
    { quality: "full_hd", height: 1080, url: "https://cdn/1080" },
  ],
};

describe("streamOf", () => {
  it("returns DASH and HLS with their MIME types", () => {
    expect(streamOf(VIDEO, "dash", "auto")).toEqual({
      kind: "dash",
      url: "https://cdn/dash",
      mimeType: STREAM_MIME.dash,
    });
    expect(streamOf(VIDEO, "hls", 360)?.mimeType).toBe("application/x-mpegurl");
  });

  it("picks the MP4 file by the saved quality, 720p for auto", () => {
    expect(streamOf(VIDEO, "mp4", "auto")?.url).toBe("https://cdn/720");
    expect(streamOf(VIDEO, "mp4", 2160)?.url).toBe("https://cdn/1080");
    expect(streamOf(VIDEO, "mp4", 480)?.url).toBe("https://cdn/360");
  });

  it("returns undefined for a missing stream", () => {
    const bare: VideoSource = { ...VIDEO, mp4: [] };
    delete (bare as { dash?: string }).dash;
    expect(streamOf(bare, "dash", "auto")).toBeUndefined();
    expect(streamOf(bare, "mp4", "auto")).toBeUndefined();
  });
});

describe("streamOrder", () => {
  it("is DASH, HLS, MP4", () => {
    expect(streamOrder()).toEqual(["dash", "hls", "mp4"]);
    expect(streamOrder({ ...REQUEST_POLICY, fallbackStreams: [] })).toEqual(["dash"]);
  });
});
