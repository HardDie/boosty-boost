import { describe, expect, it, vi } from "vitest";

import { loadFixture } from "../boosty/__fixtures__/load";
import type { BoostyError, FetchFn } from "../boosty/types";
import { POST_ID, VIDEO_ID } from "./__fixtures__/dom";
import { describeBoostyError, LOADING_TEXT, renderPlaceholder } from "./placeholder";

const TARGET = { blog: "pixel_devil", postId: POST_ID, videoId: VIDEO_ID };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    statusText: status === 200 ? "OK" : "Not Found",
  });
}

function shadowRoot(): ShadowRoot {
  return document.createElement("div").attachShadow({ mode: "open" });
}

function text(shadow: ShadowRoot, selector: string): string | null | undefined {
  return shadow.querySelector(selector)?.textContent;
}

function postWith(
  edit: (post: { title?: unknown; data: Record<string, unknown>[] }) => void,
): unknown {
  const post = loadFixture("post-public.json") as {
    title?: unknown;
    data: Record<string, unknown>[];
  };
  edit(post);
  return post;
}

describe("renderPlaceholder", () => {
  it("shows Loading… at once and the title after the fetch", async () => {
    const shadow = shadowRoot();
    const fetch = vi.fn<FetchFn>().mockResolvedValue(json(loadFixture("post-public.json")));
    const done = renderPlaceholder(shadow, {
      target: TARGET,
      fetch,
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
    });
    expect(text(shadow, ".status")).toBe(LOADING_TEXT);
    expect(text(shadow, ".title")).toBe("");
    const loaded = await done;
    expect(loaded?.video.id).toBe(VIDEO_ID);
    expect(loaded?.title).toMatch(/^Большая Распаковка!/);
    expect(text(shadow, ".title")).toMatch(/^Большая Распаковка!/);
    expect(text(shadow, ".status")).toBe(LOADING_TEXT);
    expect(shadow.querySelector("style")).not.toBeNull();
    expect(fetch).toHaveBeenCalledWith(
      `https://api.boosty.to/v1/blog/pixel_devil/post/${POST_ID}`,
      expect.anything(),
    );
  });

  it("uses the first video when the page gave no video id", async () => {
    const shadow = shadowRoot();
    await renderPlaceholder(shadow, {
      target: { blog: "pixel_devil", postId: POST_ID },
      fetch: vi.fn<FetchFn>().mockResolvedValue(json(loadFixture("post-public.json"))),
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
      apiBase: "http://localhost",
    });
    expect(text(shadow, ".title")).toMatch(/^Большая/);
  });

  it("falls back to the post title for an untitled video", async () => {
    const shadow = shadowRoot();
    const body = postWith((post) => {
      post.title = "Post title";
      for (const block of post.data) {
        block["title"] = null;
      }
    });
    await renderPlaceholder(shadow, {
      target: TARGET,
      fetch: vi.fn<FetchFn>().mockResolvedValue(json(body)),
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
    });
    expect(text(shadow, ".title")).toBe("Post title");
  });

  it("shows an empty title when neither has one", async () => {
    const shadow = shadowRoot();
    const body = postWith((post) => {
      post.title = null;
      for (const block of post.data) {
        block["title"] = "";
      }
    });
    await renderPlaceholder(shadow, {
      target: TARGET,
      fetch: vi.fn<FetchFn>().mockResolvedValue(json(body)),
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
    });
    expect(text(shadow, ".title")).toBe("");
  });

  it("says so when the video is not in the post", async () => {
    const shadow = shadowRoot();
    await renderPlaceholder(shadow, {
      target: { ...TARGET, videoId: "00000000-0000-0000-0000-000000000000" },
      fetch: vi.fn<FetchFn>().mockResolvedValue(json(loadFixture("post-public.json"))),
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
    });
    expect(text(shadow, ".status")).toBe("No video found in this post");
    expect(shadow.querySelector(".status")?.hasAttribute("data-error")).toBe(true);
  });

  it("shows the API error in plain words", async () => {
    const shadow = shadowRoot();
    await renderPlaceholder(shadow, {
      target: TARGET,
      fetch: vi.fn<FetchFn>().mockResolvedValue(json({}, 404)),
      signal: new AbortController().signal,
      onUseOriginal: vi.fn(),
    });
    expect(text(shadow, ".status")).toBe("Could not load the video: HTTP 404 Not Found");
    expect(shadow.querySelector(".status")?.hasAttribute("data-error")).toBe(true);
  });

  it("leaves the content alone after abort", async () => {
    const shadow = shadowRoot();
    const abort = new AbortController();
    const done = renderPlaceholder(shadow, {
      target: TARGET,
      fetch: () => Promise.reject(new DOMException("stop", "AbortError")),
      signal: abort.signal,
      onUseOriginal: vi.fn(),
    });
    abort.abort();
    await done;
    expect(text(shadow, ".status")).toBe(LOADING_TEXT);
  });

  it("calls onUseOriginal from the button", async () => {
    const shadow = shadowRoot();
    const onUseOriginal = vi.fn();
    const done = renderPlaceholder(shadow, {
      target: TARGET,
      fetch: vi.fn<FetchFn>().mockResolvedValue(json(loadFixture("post-public.json"))),
      signal: new AbortController().signal,
      onUseOriginal,
    });
    shadow.querySelector("button")?.click();
    expect(onUseOriginal).toHaveBeenCalledOnce();
    await done;
  });
});

describe("describeBoostyError", () => {
  it.each<[BoostyError, string]>([
    [{ kind: "network", message: "offline" }, "Network error: offline"],
    [{ kind: "aborted" }, "Request aborted"],
    [{ kind: "http", status: 500, statusText: "" }, "HTTP 500"],
    [{ kind: "invalid-payload", message: "bad" }, "Unexpected post data: bad"],
    [{ kind: "video-not-found", videoId: "v1" }, "Video v1 not found in the post"],
  ])("describes %j", (error, expected) => {
    expect(describeBoostyError(error)).toBe(expected);
  });
});
