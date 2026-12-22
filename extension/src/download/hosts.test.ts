import * as v from "valibot";
import { describe, expect, it } from "vitest";

import { loadFixture } from "../boosty/__fixtures__/load";
import { extractVideos } from "../boosty/videos";
import { PostSchema } from "../boosty/schema";
import { isVideoCdnUrl } from "./hosts";

describe("isVideoCdnUrl", () => {
  it("accepts every MP4 link of the fixture post", () => {
    const post = v.parse(PostSchema, loadFixture("post-public.json"));
    const [video] = extractVideos(post);
    expect(video?.mp4.length).toBeGreaterThan(0);
    for (const source of video?.mp4 ?? []) {
      expect(isVideoCdnUrl(source.url)).toBe(true);
    }
  });

  it.each([
    "https://vd549.okcdn.ru/?expires=1&sig=x",
    "https://vd363.okcdn.ru/video.mp4",
    "https://a.b.okcdn.ru/",
  ])("accepts %s", (url) => {
    expect(isVideoCdnUrl(url)).toBe(true);
  });

  it.each([
    "not a url",
    "http://vd549.okcdn.ru/",
    "https://okcdn.ru/",
    "https://evilokcdn.ru/",
    "https://vd549.okcdn.ru.evil.com/",
    "https://vd549.okcdn.ru:8443/",
    "https://user:pass@vd549.okcdn.ru/",
    "https://boosty.to/file.mp4",
    "file:///C:/video.mp4",
    "data:video/mp4;base64,AAAA",
  ])("rejects %s", (url) => {
    expect(isVideoCdnUrl(url)).toBe(false);
  });
});
