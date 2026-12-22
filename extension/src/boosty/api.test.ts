import { describe, expect, it, vi } from "vitest";

import { loadFixture } from "./__fixtures__/load";
import { BOOSTY_API_BASE, fetchPost, postApiUrl, refreshVideo } from "./api";
import * as barrel from "./index";
import type { BoostyApiDeps, FetchFn } from "./types";

const BLOG = "pixel_devil";
const POST_ID = "26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9";
const VIDEO_ID = "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a";

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

function depsReturning(response: Response): BoostyApiDeps & { fetch: ReturnType<typeof vi.fn> } {
  return { fetch: vi.fn<FetchFn>().mockResolvedValue(response) };
}

describe("postApiUrl", () => {
  it("builds the post endpoint", () => {
    expect(postApiUrl(BLOG, POST_ID)).toBe(
      `https://api.boosty.to/v1/blog/pixel_devil/post/${POST_ID}`,
    );
  });

  it("encodes path parts and accepts another base", () => {
    expect(postApiUrl("a/b", "c?d", "http://localhost")).toBe(
      "http://localhost/v1/blog/a%2Fb/post/c%3Fd",
    );
  });
});

describe("fetchPost", () => {
  it("returns the validated post", async () => {
    const deps = depsReturning(jsonResponse(loadFixture("post-public.json")));
    const result = await fetchPost(BLOG, POST_ID, deps);

    expect(result.ok).toBe(true);
    expect(result.ok && result.value.id).toBe(POST_ID);
    expect(deps.fetch).toHaveBeenCalledWith(`${BOOSTY_API_BASE}/v1/blog/${BLOG}/post/${POST_ID}`, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
  });

  it("passes the signal and the API base", async () => {
    const controller = new AbortController();
    const deps = {
      ...depsReturning(jsonResponse(loadFixture("post-public.json"))),
      signal: controller.signal,
      apiBase: "http://localhost:9",
    };
    await fetchPost(BLOG, POST_ID, deps);

    expect(deps.fetch).toHaveBeenCalledWith(
      `http://localhost:9/v1/blog/${BLOG}/post/${POST_ID}`,
      expect.objectContaining({ signal: controller.signal }),
    );
  });

  it("keeps unknown fields", async () => {
    const result = await fetchPost(
      BLOG,
      POST_ID,
      depsReturning(jsonResponse({ id: "p", data: [], extra: 1 })),
    );
    expect(result).toEqual({ ok: true, value: { id: "p", data: [], extra: 1 } });
  });

  it("reports a network error", async () => {
    const deps = { fetch: vi.fn<FetchFn>().mockRejectedValue(new TypeError("Failed to fetch")) };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "network", message: "Failed to fetch" },
    });
  });

  it("reports a non-Error rejection as a network error", async () => {
    const deps = { fetch: vi.fn<FetchFn>().mockRejectedValue("offline") };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "network", message: "offline" },
    });
  });

  it("reports an AbortError as aborted", async () => {
    const deps = {
      fetch: vi.fn<FetchFn>().mockRejectedValue(new DOMException("stop", "AbortError")),
    };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "aborted" },
    });
  });

  it("reports aborted when the signal fired", async () => {
    const controller = new AbortController();
    controller.abort();
    const deps = {
      fetch: vi.fn<FetchFn>().mockRejectedValue(new Error("whatever")),
      signal: controller.signal,
    };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "aborted" },
    });
  });

  it("reports aborted while reading the body", async () => {
    const controller = new AbortController();
    const response = jsonResponse({});
    vi.spyOn(response, "json").mockImplementation(() => {
      controller.abort();
      return Promise.reject(new DOMException("stop", "AbortError"));
    });
    const deps = { ...depsReturning(response), signal: controller.signal };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "aborted" },
    });
  });

  it.each([
    [403, "Forbidden"],
    [404, "Not Found"],
    [500, "Internal Server Error"],
  ])("reports HTTP %i", async (status, statusText) => {
    const deps = depsReturning(jsonResponse({ error: "x" }, { status, statusText }));
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "http", status, statusText },
    });
  });

  it("reports a body that is not JSON", async () => {
    const deps = depsReturning(new Response("<html>", { status: 200 }));
    const result = await fetchPost(BLOG, POST_ID, deps);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error.kind).toBe("invalid-payload");
  });

  it.each([
    ["null", null],
    ["missing data", { id: "p" }],
    ["data is not an array", { id: "p", data: {} }],
    ["block without type", { id: "p", data: [{}] }],
    ["video without id", { id: "p", data: [{ type: "ok_video", duration: 1, playerUrls: [] }] }],
    [
      "video with empty id",
      { id: "p", data: [{ type: "ok_video", id: "", duration: 1, playerUrls: [] }] },
    ],
    [
      "video with negative duration",
      { id: "p", data: [{ type: "ok_video", id: "v", duration: -1, playerUrls: [] }] },
    ],
    [
      "video with bad playerUrls",
      { id: "p", data: [{ type: "ok_video", id: "v", duration: 1, playerUrls: [{ type: 1 }] }] },
    ],
  ])("reports an invalid payload: %s", async (_name, body) => {
    const result = await fetchPost(BLOG, POST_ID, depsReturning(jsonResponse(body)));
    expect(result.ok).toBe(false);
    if (!result.ok && result.error.kind === "invalid-payload") {
      expect(result.error.message).not.toBe("");
    } else {
      expect.unreachable("expected an invalid-payload error");
    }
  });
});

describe("refreshVideo", () => {
  it("returns fresh sources for the video", async () => {
    const deps = depsReturning(jsonResponse(loadFixture("post-public.json")));
    const result = await refreshVideo(BLOG, POST_ID, VIDEO_ID, deps);

    expect(result.ok).toBe(true);
    expect(result.ok && result.value.id).toBe(VIDEO_ID);
    expect(result.ok && result.value.hls).toContain("video.m3u8");
  });

  it("reports a missing video", async () => {
    const deps = depsReturning(jsonResponse(loadFixture("post-public.json")));
    expect(await refreshVideo(BLOG, POST_ID, "gone", deps)).toEqual({
      ok: false,
      error: { kind: "video-not-found", videoId: "gone" },
    });
  });

  it("passes fetch errors through", async () => {
    const deps = depsReturning(jsonResponse({}, { status: 503, statusText: "Unavailable" }));
    expect(await refreshVideo(BLOG, POST_ID, VIDEO_ID, deps)).toEqual({
      ok: false,
      error: { kind: "http", status: 503, statusText: "Unavailable" },
    });
  });
});

describe("index", () => {
  it("re-exports the public API", () => {
    expect(barrel.fetchPost).toBe(fetchPost);
    expect(barrel.refreshVideo).toBe(refreshVideo);
    expect(typeof barrel.parsePostUrl).toBe("function");
    expect(typeof barrel.extractVideos).toBe("function");
    expect(barrel.OK_VIDEO_TYPE).toBe("ok_video");
  });
});
