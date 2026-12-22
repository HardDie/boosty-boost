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
import { type PageHandle, startPage } from "./controller";
import * as barrel from "./index";
import { HIDDEN_ATTRIBUTE } from "./mount";
import { findPlayerRoots, HOST_ATTRIBUTE } from "./selectors";
import type { PlayerRenderer } from "./types";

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

  it("exports the public API from the barrel", () => {
    expect(barrel.startPage).toBe(startPage);
    expect(typeof barrel.createPlayerDetector).toBe("function");
    expect(typeof barrel.watchUrl).toBe("function");
  });
});
