// @vitest-environment-options {"url": "https://boosty.to/"}
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FEED_URL,
  flush,
  POST_ID,
  POST_URL,
  SECOND_POST_ID,
  SECOND_VIDEO_ID,
  useFixture,
  VIDEO_ID,
} from "./__fixtures__/dom";
import { createPlayerDetector, type DetectorOptions, type PlayerDetector } from "./detector";
import type { FoundPlayer } from "./types";

let detector: PlayerDetector | undefined;

function start(url: string, extra: Partial<DetectorOptions> = {}) {
  let pageUrl = url;
  const onFound = vi.fn<(p: FoundPlayer) => void>();
  const onRemoved = vi.fn<(p: FoundPlayer) => void>();
  detector = createPlayerDetector({
    root: document,
    getPageUrl: () => pageUrl,
    onFound,
    onRemoved,
    ...extra,
  });
  return {
    onFound,
    onRemoved,
    detector,
    setUrl: (next: string) => {
      pageUrl = next;
    },
  };
}

afterEach(() => {
  detector?.stop();
  detector = undefined;
  document.body.innerHTML = "";
});

describe("createPlayerDetector", () => {
  it("reports the post page player on start", () => {
    useFixture("post-page.html");
    const { onFound } = start(POST_URL);
    expect(onFound).toHaveBeenCalledOnce();
    expect(onFound.mock.calls[0]?.[0].target).toEqual({
      blog: "pixel_devil",
      postId: POST_ID,
      videoId: VIDEO_ID,
    });
  });

  it("reports every feed player once", () => {
    useFixture("feed.html");
    const { onFound, detector: d } = start(FEED_URL);
    d.scan();
    d.scan();
    expect(onFound.mock.calls.map((c) => c[0].target.postId)).toEqual([POST_ID, SECOND_POST_ID]);
    expect(d.players()).toHaveLength(2);
  });

  it("finds players added later", async () => {
    const { onFound } = start(FEED_URL);
    expect(onFound).not.toHaveBeenCalled();
    useFixture("feed.html");
    await flush();
    expect(onFound).toHaveBeenCalledTimes(2);
  });

  it("reports removed players", async () => {
    useFixture("feed.html");
    const { onRemoved, detector: d } = start(FEED_URL);
    document.querySelector(`[data-post-id="${POST_ID}"]`)?.remove();
    await flush();
    expect(onRemoved).toHaveBeenCalledOnce();
    expect(onRemoved.mock.calls[0]?.[0].target.postId).toBe(POST_ID);
    expect(d.players().map((p) => p.target.videoId)).toEqual([SECOND_VIDEO_ID]);
  });

  it("re-reports an element that now shows another video", async () => {
    useFixture("post-page.html");
    const { onFound, onRemoved } = start(POST_URL);
    document.querySelector(`#video-${VIDEO_ID}`)?.setAttribute("id", `video-${SECOND_VIDEO_ID}`);
    await flush();
    expect(onRemoved).toHaveBeenCalledOnce();
    expect(onFound).toHaveBeenCalledTimes(2);
    expect(onFound.mock.calls[1]?.[0].target.videoId).toBe(SECOND_VIDEO_ID);
    expect(onFound.mock.calls[1]?.[0].element).toBe(onFound.mock.calls[0]?.[0].element);
  });

  it("drops a player that no longer resolves", () => {
    document.body.innerHTML = '<div class="VideoPlayerContainer-scss--module_root_X"></div>';
    const { onFound, onRemoved, detector: d, setUrl } = start(POST_URL);
    expect(onFound).toHaveBeenCalledOnce();
    setUrl("https://boosty.to/");
    d.scan();
    expect(onRemoved).toHaveBeenCalledOnce();
    expect(d.players()).toEqual([]);
  });

  it("ignores unresolvable players", () => {
    document.body.innerHTML = '<div class="VideoPlayerContainer-scss--module_root_X"></div>';
    const { onFound } = start("https://boosty.to/");
    expect(onFound).not.toHaveBeenCalled();
  });

  it("calls onMutation before scanning after DOM changes", async () => {
    const order: string[] = [];
    start(FEED_URL, {
      onMutation: () => order.push("mutation"),
      onFound: () => order.push("found"),
    });
    useFixture("feed.html");
    await flush();
    expect(order).toEqual(["mutation", "found", "found"]);
  });

  it("goes quiet after stop", async () => {
    const { onFound, detector: d } = start(FEED_URL);
    d.stop();
    useFixture("feed.html");
    d.scan();
    await flush();
    expect(onFound).not.toHaveBeenCalled();
  });

  it("uses an injected MutationObserver", () => {
    const observe = vi.fn();
    class FakeObserver {
      observe = observe;
      disconnect = vi.fn();
      takeRecords = () => [];
    }
    start(FEED_URL, { MutationObserver: FakeObserver as unknown as typeof MutationObserver });
    expect(observe).toHaveBeenCalledWith(document, expect.objectContaining({ subtree: true }));
  });
});
