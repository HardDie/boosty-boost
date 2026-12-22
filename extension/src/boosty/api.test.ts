import { describe, expect, it, vi } from "vitest";

import { loadFixture } from "./__fixtures__/load";
import { AUTH_RETRY_DELAY_MS, BOOSTY_API_BASE, fetchPost, postApiUrl, refreshVideo } from "./api";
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

describe("fetchPost auth (roadmap step 26)", () => {
  const TOKEN = "fake-token-1";

  function headersOf(fetch: ReturnType<typeof vi.fn>, call: number): unknown {
    return (fetch.mock.calls[call]?.[1] as RequestInit | undefined)?.headers;
  }

  it("sends the viewer's token as a bearer header", async () => {
    const deps = {
      ...depsReturning(jsonResponse(loadFixture("post-public.json"))),
      getAccessToken: () => TOKEN,
    };
    expect((await fetchPost(BLOG, POST_ID, deps)).ok).toBe(true);
    expect(headersOf(deps.fetch, 0)).toEqual({
      Accept: "application/json",
      Authorization: `Bearer ${TOKEN}`,
    });
  });

  it("sends no Authorization when anonymous", async () => {
    const deps = {
      ...depsReturning(jsonResponse(loadFixture("post-public.json"))),
      getAccessToken: () => null,
    };
    await fetchPost(BLOG, POST_ID, deps);
    expect(headersOf(deps.fetch, 0)).toEqual({ Accept: "application/json" });
  });

  it("reads the token at each call", async () => {
    const tokens = ["a", "b"];
    const fetch = vi.fn<FetchFn>(() =>
      Promise.resolve(jsonResponse(loadFixture("post-public.json"))),
    );
    const deps = { fetch, getAccessToken: () => tokens.shift() ?? null };
    await fetchPost(BLOG, POST_ID, deps);
    await fetchPost(BLOG, POST_ID, deps);
    expect(headersOf(fetch, 0)).toMatchObject({ Authorization: "Bearer a" });
    expect(headersOf(fetch, 1)).toMatchObject({ Authorization: "Bearer b" });
  });

  it("reads the auth cookie by default", async () => {
    document.cookie = `auth=${encodeURIComponent(JSON.stringify({ accessToken: "cookie-tok" }))}`;
    try {
      const deps = depsReturning(jsonResponse(loadFixture("post-public.json")));
      await fetchPost(BLOG, POST_ID, deps);
      expect(headersOf(deps.fetch, 0)).toMatchObject({ Authorization: "Bearer cookie-tok" });
    } finally {
      document.cookie = "auth=; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    }
    expect(barrel.cookieAccessToken()).toBeNull();
  });

  it("reports no-access for an anonymous answer of a paid post", async () => {
    const deps = depsReturning(jsonResponse(loadFixture("post-no-access.json")));
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "no-access" },
    });
  });

  it("retries a 401 once with the refreshed token", async () => {
    const tokens = ["old", "new"];
    const fetch = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(jsonResponse({}, { status: 401, statusText: "Unauthorized" }))
      .mockResolvedValueOnce(jsonResponse(loadFixture("post-public.json")));
    const deps = { fetch, getAccessToken: () => tokens.shift() ?? null };
    expect((await fetchPost(BLOG, POST_ID, deps)).ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(headersOf(fetch, 1)).toMatchObject({ Authorization: "Bearer new" });
  });

  it("waits before the retry when the token did not change", async () => {
    vi.useFakeTimers();
    try {
      let reads = 0;
      const fetch = vi
        .fn<FetchFn>()
        .mockResolvedValueOnce(jsonResponse({}, { status: 401 }))
        .mockResolvedValueOnce(jsonResponse(loadFixture("post-public.json")));
      const getAccessToken = (): string => {
        reads += 1;
        return reads < 3 ? "same" : "refreshed";
      };
      const done = fetchPost(BLOG, POST_ID, { fetch, getAccessToken });
      await vi.advanceTimersByTimeAsync(AUTH_RETRY_DELAY_MS - 1);
      expect(fetch).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect((await done).ok).toBe(true);
      expect(headersOf(fetch, 1)).toMatchObject({ Authorization: "Bearer refreshed" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports no-access after a second 401", async () => {
    const fetch = vi.fn<FetchFn>(() =>
      Promise.resolve(jsonResponse({}, { status: 401, statusText: "Unauthorized" })),
    );
    const deps = { fetch, getAccessToken: () => TOKEN, authRetryDelayMs: 0 };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "no-access" },
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("passes a network error of the retry through", async () => {
    const fetch = vi
      .fn<FetchFn>()
      .mockResolvedValueOnce(jsonResponse({}, { status: 401 }))
      .mockRejectedValueOnce(new TypeError("Failed to fetch"));
    const deps = { fetch, getAccessToken: () => TOKEN, authRetryDelayMs: 0 };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "network", message: "Failed to fetch" },
    });
  });

  it("stops waiting for the retry when aborted", async () => {
    const controller = new AbortController();
    const fetch = vi.fn<FetchFn>().mockResolvedValue(jsonResponse({}, { status: 401 }));
    const done = fetchPost(BLOG, POST_ID, {
      fetch,
      getAccessToken: () => TOKEN,
      signal: controller.signal,
      authRetryDelayMs: 60_000,
    });
    // Fires while the retry waits, long after the first answer.
    setTimeout(() => {
      controller.abort();
    }, 20);
    expect(await done).toEqual({ ok: false, error: { kind: "aborted" } });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not wait when the signal already fired", async () => {
    const controller = new AbortController();
    const fetch = vi.fn<FetchFn>(() => {
      controller.abort();
      return Promise.resolve(jsonResponse({}, { status: 401 }));
    });
    const deps = { fetch, getAccessToken: () => TOKEN, signal: controller.signal };
    expect(await fetchPost(BLOG, POST_ID, deps)).toEqual({
      ok: false,
      error: { kind: "aborted" },
    });
  });

  it("never puts the token into an error", async () => {
    const fetch = vi.fn<FetchFn>().mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await fetchPost(BLOG, POST_ID, { fetch, getAccessToken: () => TOKEN });
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });
});

describe("refreshVideo", () => {
  it("sends the viewer's token for fresh links", async () => {
    const deps = {
      ...depsReturning(jsonResponse(loadFixture("post-public.json"))),
      getAccessToken: () => "fake-token-2",
    };
    expect((await refreshVideo(BLOG, POST_ID, VIDEO_ID, deps)).ok).toBe(true);
    expect((deps.fetch.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer fake-token-2",
    });
  });

  it("reports no-access when the post is closed now", async () => {
    const deps = depsReturning(jsonResponse(loadFixture("post-no-access.json")));
    expect(await refreshVideo(BLOG, POST_ID, VIDEO_ID, deps)).toEqual({
      ok: false,
      error: { kind: "no-access" },
    });
  });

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
    expect(barrel.AUTH_RETRY_DELAY_MS).toBe(1000);
    expect(typeof barrel.readAccessToken).toBe("function");
  });
});
