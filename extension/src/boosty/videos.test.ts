import * as v from "valibot";
import { describe, expect, it } from "vitest";

import { loadFixture } from "./__fixtures__/load";
import { type Post, PostSchema } from "./schema";
import { extractVideos, MP4_QUALITY_HEIGHT } from "./videos";

function parsePost(input: unknown): Post {
  return v.parse(PostSchema, input);
}

describe("extractVideos on the real post shape", () => {
  const videos = extractVideos(parsePost(loadFixture("post-public.json")));

  it("finds the single video", () => {
    expect(videos).toHaveLength(1);
  });

  it("maps metadata", () => {
    const video = videos[0];
    expect(video).toMatchObject({
      id: "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a",
      vid: "17156004063885",
      duration: 2869,
      width: 3840,
      height: 2160,
      timeCode: 0,
      preview: "https://images.boosty.to/image/441604cb-ccf8-438f-a009-80f6f2904c9b",
      failoverHost: "vd363.okcdn.ru",
    });
    expect(video?.title).not.toBe("");
  });

  it("picks HLS and DASH", () => {
    expect(videos[0]?.hls).toMatch(/^https:\/\/vd549\.okcdn\.ru\/video\.m3u8\?/);
    expect(videos[0]?.dash).toMatch(/^https:\/\/vd549\.okcdn\.ru\/\?.*type=1/);
  });

  it("lists every MP4 quality sorted from low to high", () => {
    expect(videos[0]?.mp4.map((item) => [item.quality, item.height])).toEqual([
      ["tiny", 144],
      ["lowest", 240],
      ["low", 360],
      ["medium", 480],
      ["high", 720],
      ["full_hd", 1080],
      ["quad_hd", 1440],
      ["ultra_hd", 2160],
    ]);
    for (const item of videos[0]?.mp4 ?? []) {
      expect(item.url).toMatch(/^https:\/\//);
    }
  });
});

describe("extractVideos edge cases", () => {
  it("returns an empty list for a post without videos", () => {
    const post = parsePost({ id: "p", data: [{ type: "text", content: "" }] });
    expect(extractVideos(post)).toEqual([]);
  });

  it("drops empty and unknown URLs, keeps the first duplicate", () => {
    const post = parsePost({
      id: "p",
      data: [
        {
          type: "ok_video",
          id: "v1",
          duration: 10,
          playerUrls: [
            { type: "hls", url: "" },
            { type: "hls", url: "https://a/first.m3u8" },
            { type: "hls", url: "https://a/second.m3u8" },
            { type: "dash", url: "   " },
            { type: "high", url: "https://a/720.mp4" },
            { type: "tiny", url: "https://a/144.mp4" },
            { type: "live_hls", url: "https://a/live.m3u8" },
            { type: "toString", url: "https://a/proto.mp4" },
          ],
        },
      ],
    });
    expect(extractVideos(post)).toEqual([
      {
        id: "v1",
        title: "",
        duration: 10,
        timeCode: 0,
        hls: "https://a/first.m3u8",
        mp4: [
          { quality: "tiny", height: 144, url: "https://a/144.mp4" },
          { quality: "high", height: 720, url: "https://a/720.mp4" },
        ],
      },
    ]);
  });

  it("treats null and empty optional fields as absent", () => {
    const post = parsePost({
      id: "p",
      data: [
        {
          type: "ok_video",
          id: "v1",
          vid: "",
          title: null,
          duration: 0,
          width: null,
          height: null,
          preview: "",
          timeCode: null,
          failoverHost: "",
          playerUrls: [],
        },
      ],
    });
    expect(extractVideos(post)).toEqual([
      { id: "v1", title: "", duration: 0, timeCode: 0, mp4: [] },
    ]);
  });

  it("keeps several videos in document order", () => {
    const block = (id: string) => ({ type: "ok_video", id, duration: 1, playerUrls: [] });
    const post = parsePost({
      id: "p",
      data: [block("a"), { type: "text" }, block("b")],
    });
    expect(extractVideos(post).map((video) => video.id)).toEqual(["a", "b"]);
  });

  it("knows the height of every quality", () => {
    expect(Object.values(MP4_QUALITY_HEIGHT)).toEqual([144, 240, 360, 480, 720, 1080, 1440, 2160]);
  });
});
