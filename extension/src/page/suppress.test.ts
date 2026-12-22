import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attachShadowVideo, flush, stubMedia, useFixture } from "./__fixtures__/dom";
import { collectVideos, suppressVideos, SWEEP_INTERVAL_MS } from "./suppress";

function container(): HTMLElement {
  const el = document.querySelector<HTMLElement>(
    '[class*="VideoPlayerContainer-scss--module_root_"]',
  );
  if (el === null) {
    throw new Error("no player");
  }
  return el;
}

describe("collectVideos", () => {
  it("finds videos in light DOM and nested open shadow roots", () => {
    useFixture("post-page.html");
    const inShadow = attachShadowVideo(container());
    const nestedHost = document.createElement("div");
    inShadow.after(nestedHost);
    const nested = document.createElement("video");
    nestedHost.attachShadow({ mode: "open" }).append(nested);
    const light = document.createElement("video");
    container().append(light);
    const { videos, shadows } = collectVideos(container());
    expect(new Set(videos)).toEqual(new Set([inShadow, nested, light]));
    expect(shadows).toHaveLength(2);
  });
});

describe("suppressVideos", () => {
  let media: ReturnType<typeof stubMedia>;

  beforeEach(() => {
    media = stubMedia();
    useFixture("post-page.html");
  });

  it("pauses and mutes, then restores muted on release", () => {
    const video = attachShadowVideo(container());
    const release = suppressVideos(container());
    expect(media.pause).toHaveBeenCalledOnce();
    expect(video.muted).toBe(true);
    release();
    release();
    expect(video.muted).toBe(false);
  });

  it("keeps a video that was muted before muted", () => {
    const video = attachShadowVideo(container());
    video.muted = true;
    suppressVideos(container())();
    expect(video.muted).toBe(true);
  });

  it("pauses again when the original tries to play", () => {
    const video = attachShadowVideo(container());
    const release = suppressVideos(container());
    media.pause.mockClear();
    video.dispatchEvent(new Event("play"));
    expect(media.pause).toHaveBeenCalledOnce();
    release();
    video.dispatchEvent(new Event("play"));
    expect(media.pause).toHaveBeenCalledOnce();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("catches a shadow root attached later on the next sweep", () => {
    vi.useFakeTimers();
    const release = suppressVideos(container());
    const video = attachShadowVideo(container());
    expect(video.muted).toBe(false);
    vi.advanceTimersByTime(SWEEP_INTERVAL_MS);
    expect(video.muted).toBe(true);
    release();
    vi.advanceTimersByTime(SWEEP_INTERVAL_MS);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("catches videos added later to light DOM and known shadow roots", async () => {
    const early = attachShadowVideo(container());
    const release = suppressVideos(container());
    const light = document.createElement("video");
    container().append(light);
    const late = document.createElement("video");
    early.after(late);
    await flush();
    expect(light.muted).toBe(true);
    expect(late.muted).toBe(true);
    release();
    expect(late.muted).toBe(false);
  });

  it("removes a plain src and puts it back", () => {
    const video = document.createElement("video");
    video.setAttribute("src", "https://cdn.example.invalid/v.mp4");
    container().append(video);
    const release = suppressVideos(container());
    expect(video.hasAttribute("src")).toBe(false);
    expect(media.load).toHaveBeenCalledOnce();
    release();
    expect(video.getAttribute("src")).toBe("https://cdn.example.invalid/v.mp4");
    expect(media.load).toHaveBeenCalledTimes(2);
  });

  it.each(["blob:https://boosty.to/1", ""])("leaves src %j in place", (src) => {
    const video = document.createElement("video");
    video.setAttribute("src", src);
    container().append(video);
    suppressVideos(container())();
    expect(video.getAttribute("src")).toBe(src);
    expect(media.load).not.toHaveBeenCalled();
  });
});
