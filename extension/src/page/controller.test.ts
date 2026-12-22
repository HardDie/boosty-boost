// @vitest-environment-options {"url": "https://boosty.to/"}
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loadFixture } from "../boosty/__fixtures__/load";
import type { FetchFn } from "../boosty/types";
import {
  attachShadowVideo,
  FEED_URL,
  flush,
  POST_ID,
  POST_URL,
  setUrl,
  stubMedia,
  useFixture,
} from "./__fixtures__/dom";
import { KEPT_ATTRIBUTE, type PageHandle, startPage } from "./controller";
import * as barrel from "./index";
import { HIDDEN_ATTRIBUTE } from "./mount";
import { RETURN_ATTRIBUTE } from "./return-button";
import { findPlayerRoots, HOST_ATTRIBUTE } from "./selectors";
import type { PlayerRenderer, RenderOptions } from "./types";

let page: PageHandle | undefined;

function fakeFetch() {
  return vi.fn<FetchFn>((url: string) =>
    Promise.resolve(
      url.endsWith(POST_ID)
        ? new Response(JSON.stringify(loadFixture("post-public.json")))
        : new Response("{}", { status: 404, statusText: "Not Found" }),
    ),
  );
}

function start(useOriginal = false, fetch = fakeFetch()) {
  page = startPage({
    document,
    window,
    fetch,
    useOriginalPlayer: () => useOriginal,
  });
  return { page, fetch };
}

function hosts(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(`[${HOST_ATTRIBUTE}]`)];
}

beforeEach(() => {
  stubMedia();
});

afterEach(() => {
  page?.stop();
  page = undefined;
  document.body.innerHTML = "";
  setUrl("https://boosty.to/");
});

describe("startPage", () => {
  it("replaces the post page player and shows the title", async () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const video = attachShadowVideo(document);
    const { fetch } = start();
    const [original] = findPlayerRoots(document);
    expect(original?.hasAttribute(HIDDEN_ATTRIBUTE)).toBe(true);
    expect(video.muted).toBe(true);
    expect(hosts()).toHaveLength(1);
    await flush();
    expect(fetch).toHaveBeenCalledOnce();
    expect(hosts()[0]?.shadowRoot?.querySelector(".title")?.textContent).toMatch(/^Большая/);
  });

  it("replaces every feed player once", async () => {
    setUrl(FEED_URL);
    useFixture("feed.html");
    const { fetch, page: p } = start();
    await flush();
    await flush();
    expect(hosts()).toHaveLength(2);
    expect(p.mounted()).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);
    const statuses = hosts().map((h) => h.shadowRoot?.querySelector(".status")?.textContent);
    expect(statuses).toEqual(["Loading…", "Could not load the video: HTTP 404 Not Found"]);
  });

  it("keeps the original when useOriginalPlayer is true", () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    start(true);
    expect(hosts()).toEqual([]);
  });

  it("switches back to the original from the button and stays there", async () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const { page: p } = start();
    hosts()[0]?.shadowRoot?.querySelector("button")?.click();
    expect(hosts()).toEqual([]);
    expect(p.mounted()).toEqual([]);
    const [original] = findPlayerRoots(document);
    expect(original?.hasAttribute(HIDDEN_ATTRIBUTE)).toBe(false);
    document.body.append(document.createElement("div"));
    await flush();
    expect(hosts()).toEqual([]);
  });

  it("ignores restore of an element it did not mount", () => {
    setUrl(POST_URL);
    const { page: p } = start();
    p.restore(document.body);
    expect(p.mounted()).toEqual([]);
  });

  it("follows single-page navigation from feed to post", async () => {
    setUrl(FEED_URL);
    useFixture("feed.html");
    const { page: p } = start();
    expect(p.mounted()).toHaveLength(2);
    window.history.pushState(null, "", POST_URL);
    useFixture("post-page.html");
    await flush();
    expect(p.mounted()).toHaveLength(1);
    expect(hosts()).toHaveLength(1);
  });

  it("re-mounts when the same element moves to another post", async () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const { page: p, fetch } = start();
    const [original] = findPlayerRoots(document);
    original
      ?.closest("[data-post-id]")
      ?.setAttribute("data-post-id", "f6a7e4a7-5559-48ca-8191-37830a86e764");
    document.querySelector("#comments")?.remove();
    // The page URL changes behind the isolated world's back; a mutation reveals it.
    History.prototype.pushState.call(
      window.history,
      null,
      "",
      "/pixel_devil/posts/f6a7e4a7-5559-48ca-8191-37830a86e764",
    );
    document.body.append(document.createElement("div"));
    await flush();
    expect(p.mounted()).toEqual([original]);
    expect(fetch.mock.calls.map((c) => c[0].slice(-36))).toEqual([
      POST_ID,
      "f6a7e4a7-5559-48ca-8191-37830a86e764",
    ]);
  });

  it("rescans when the URL changes without a DOM change", () => {
    setUrl("https://boosty.to/");
    document.body.innerHTML = '<div class="VideoPlayerContainer-scss--module_root_X"></div>';
    const { page: p } = start();
    expect(p.mounted()).toEqual([]);
    window.history.pushState(null, "", POST_URL);
    expect(p.mounted()).toHaveLength(1);
  });

  it("allows a new mount after a restored player left the DOM", async () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const { page: p } = start();
    const [original] = findPlayerRoots(document);
    if (original === undefined) {
      throw new Error("no player");
    }
    p.restore(original);
    const parent = original.parentElement;
    original.remove();
    await flush();
    parent?.append(original);
    await flush();
    expect(p.mounted()).toEqual([original]);
  });

  it("restores everything on stop", () => {
    setUrl(FEED_URL);
    useFixture("feed.html");
    const { page: p } = start();
    p.stop();
    expect(hosts()).toEqual([]);
    expect(document.querySelectorAll(`[${HIDDEN_ATTRIBUTE}]`)).toHaveLength(0);
    page = undefined;
  });

  it("passes an injected observer and API base through", () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const fetch = fakeFetch();
    page = startPage({
      document,
      window,
      fetch,
      useOriginalPlayer: () => false,
      apiBase: "http://localhost",
      MutationObserver,
    });
    expect(fetch.mock.calls[0]?.[0]).toMatch(/^http:\/\/localhost\//);
  });

  it("uses an injected renderer and aborts it on restore", () => {
    setUrl(POST_URL);
    useFixture("post-page.html");
    const signals: AbortSignal[] = [];
    const renderPlayer = vi.fn<PlayerRenderer>((_shadow, options) => {
      signals.push(options.signal);
    });
    page = startPage({
      document,
      window,
      fetch: fakeFetch(),
      useOriginalPlayer: () => false,
      renderPlayer,
    });
    expect(renderPlayer).toHaveBeenCalledOnce();
    expect(renderPlayer.mock.calls[0]?.[1].target.postId).toBe(POST_ID);
    const [original] = findPlayerRoots(document);
    if (original === undefined) {
      throw new Error("no player");
    }
    page.restore(original);
    expect(signals[0]?.aborted).toBe(true);
  });

  describe("keeps Boosty's player without access (roadmap step 26)", () => {
    function noAccessFetch(): ReturnType<typeof vi.fn<FetchFn>> {
      return vi.fn<FetchFn>(() =>
        Promise.resolve(new Response(JSON.stringify(loadFixture("post-no-access.json")))),
      );
    }

    beforeEach(() => {
      setUrl(POST_URL);
      useFixture("post-page.html");
    });

    it("restores the original at once, with no error box and no way back", async () => {
      const video = attachShadowVideo(document);
      start(false, noAccessFetch());
      const [original] = findPlayerRoots(document);
      expect(hosts()).toHaveLength(1);
      await flush();
      expect(hosts()).toEqual([]);
      expect(original?.hasAttribute(HIDDEN_ATTRIBUTE)).toBe(false);
      expect(original?.getAttribute(KEPT_ATTRIBUTE)).toBe("no-access");
      expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).toBeNull();
      expect(video.muted).toBe(false);
    });

    it("does not mount again on a rescan; stop clears the mark", async () => {
      const fetch = noAccessFetch();
      start(false, fetch);
      await flush();
      document.body.append(document.createElement("div"));
      await flush();
      expect(hosts()).toEqual([]);
      expect(fetch).toHaveBeenCalledOnce();
      page?.stop();
      expect(document.querySelector(`[${KEPT_ATTRIBUTE}]`)).toBeNull();
    });

    it("ignores a late call after the player went back", () => {
      const calls: RenderOptions[] = [];
      page = startPage({
        document,
        window,
        fetch: fakeFetch(),
        useOriginalPlayer: () => false,
        getAccessToken: () => "fake-token",
        renderPlayer: (_shadow, options) => {
          calls.push(options);
        },
      });
      expect(calls[0]?.getAccessToken?.()).toBe("fake-token");
      calls[0]?.onUseOriginal();
      calls[0]?.onKeepOriginal("no-video");
      expect(document.querySelector(`[${KEPT_ATTRIBUTE}]`)).toBeNull();
      expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).not.toBeNull();
    });
  });

  describe("keeps the position when switching players (UC-08 1a)", () => {
    /** Starts with a renderer that records its options. */
    function startRecording(): { calls: RenderOptions[]; original: HTMLElement } {
      const calls: RenderOptions[] = [];
      page = startPage({
        document,
        window,
        fetch: fakeFetch(),
        useOriginalPlayer: () => false,
        renderPlayer: (_shadow, options) => {
          calls.push(options);
        },
      });
      const [original] = findPlayerRoots(document);
      if (original === undefined) {
        throw new Error("no player");
      }
      return { calls, original };
    }

    function returnButton(): HTMLButtonElement | null {
      return (
        document.querySelector(`[${RETURN_ATTRIBUTE}]`)?.shadowRoot?.querySelector("button") ?? null
      );
    }

    function played(video: HTMLVideoElement, length: number): void {
      Object.defineProperty(video, "played", { configurable: true, get: () => ({ length }) });
    }

    beforeEach(() => {
      setUrl(POST_URL);
      useFixture("post-page.html");
    });

    it("seeks the original to our position and shows a way back", () => {
      const video = attachShadowVideo(document);
      const { calls, original } = startRecording();
      expect(calls[0]?.startAt).toBeUndefined();
      calls[0]?.onUseOriginal(42);
      expect(hosts()).toEqual([]);
      expect(original.nextElementSibling?.hasAttribute(RETURN_ATTRIBUTE)).toBe(true);
      // No metadata yet: the seek waits for it.
      expect(video.currentTime).toBe(0);
      video.dispatchEvent(new Event("loadedmetadata"));
      expect(video.currentTime).toBe(42);
    });

    it("continues ours where the original played to", () => {
      const video = attachShadowVideo(document);
      const { calls } = startRecording();
      calls[0]?.onUseOriginal(42);
      played(video, 1);
      video.currentTime = 90;
      returnButton()?.click();
      expect(calls).toHaveLength(2);
      expect(calls[1]?.startAt).toBe(90);
      expect(hosts()).toHaveLength(1);
      expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).toBeNull();
      expect(video.muted).toBe(true);
    });

    it("falls back to our handed position when the original never played", () => {
      const video = attachShadowVideo(document);
      const { calls } = startRecording();
      calls[0]?.onUseOriginal(42);
      played(video, 0);
      returnButton()?.click();
      expect(calls[1]?.startAt).toBe(42);
    });

    it("falls back to the saved position without any hand-off", () => {
      const { calls } = startRecording();
      calls[0]?.onUseOriginal(Number.NaN);
      returnButton()?.click();
      expect(calls[1]?.startAt).toBeUndefined();
      calls[1]?.onUseOriginal();
      returnButton()?.click();
      expect(calls[2]?.startAt).toBeUndefined();
    });

    it("starts at the original's position when it played before the mount", () => {
      const video = attachShadowVideo(document);
      played(video, 1);
      video.currentTime = 15;
      const { calls } = startRecording();
      expect(calls[0]?.startAt).toBe(15);
    });

    it("cancels a pending seek when switching back", () => {
      const video = attachShadowVideo(document);
      const { calls } = startRecording();
      calls[0]?.onUseOriginal(42);
      returnButton()?.click();
      video.dispatchEvent(new Event("loadedmetadata"));
      expect(video.currentTime).toBe(0);
    });

    it("drops the way back when the player leaves the DOM or on stop", async () => {
      const { calls, original } = startRecording();
      calls[0]?.onUseOriginal(42);
      original.remove();
      await flush();
      expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).toBeNull();

      useFixture("post-page.html");
      await flush();
      calls.at(-1)?.onUseOriginal(10);
      expect(returnButton()).not.toBeNull();
      page?.stop();
      page = undefined;
      expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).toBeNull();
    });
  });

  it("exports the public API from the barrel", () => {
    expect(barrel.startPage).toBe(startPage);
    expect(barrel.KEPT_ATTRIBUTE).toBe(KEPT_ATTRIBUTE);
    expect(typeof barrel.createPlayerDetector).toBe("function");
    expect(typeof barrel.watchUrl).toBe("function");
  });
});
