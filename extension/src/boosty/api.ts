import * as v from "valibot";

import { type Post, PostSchema } from "./schema";
import type { BoostyApiDeps, BoostyResult, VideoSource } from "./types";
import { extractVideos } from "./videos";

/** Origin of the public Boosty API. */
export const BOOSTY_API_BASE = "https://api.boosty.to";

/** URL of the post JSON for `blog` and `postId`. */
export function postApiUrl(blog: string, postId: string, apiBase = BOOSTY_API_BASE): string {
  return `${apiBase}/v1/blog/${encodeURIComponent(blog)}/post/${encodeURIComponent(postId)}`;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isAbort(error: unknown, signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true || (error instanceof DOMException && error.name === "AbortError");
}

/**
 * Fetches and validates one post.
 * No auth header is sent; paid posts are out of scope for now.
 * Never throws: every failure is a typed `BoostyError`.
 */
export async function fetchPost(
  blog: string,
  postId: string,
  deps: BoostyApiDeps,
): Promise<BoostyResult<Post>> {
  const init: RequestInit = { method: "GET", headers: { Accept: "application/json" } };
  if (deps.signal !== undefined) {
    init.signal = deps.signal;
  }

  let response: Response;
  try {
    response = await deps.fetch(postApiUrl(blog, postId, deps.apiBase), init);
  } catch (error) {
    if (isAbort(error, deps.signal)) {
      return { ok: false, error: { kind: "aborted" } };
    }
    return { ok: false, error: { kind: "network", message: describe(error) } };
  }

  if (!response.ok) {
    return {
      ok: false,
      error: { kind: "http", status: response.status, statusText: response.statusText },
    };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    if (isAbort(error, deps.signal)) {
      return { ok: false, error: { kind: "aborted" } };
    }
    return { ok: false, error: { kind: "invalid-payload", message: describe(error) } };
  }

  const parsed = v.safeParse(PostSchema, json);
  if (!parsed.success) {
    return { ok: false, error: { kind: "invalid-payload", message: v.summarize(parsed.issues) } };
  }
  return { ok: true, value: parsed.output };
}

/**
 * Refetches the post and returns fresh sources for one video.
 * Used when URLs expired or broke after an IP change.
 */
export async function refreshVideo(
  blog: string,
  postId: string,
  videoId: string,
  deps: BoostyApiDeps,
): Promise<BoostyResult<VideoSource>> {
  const post = await fetchPost(blog, postId, deps);
  if (!post.ok) {
    return post;
  }
  const video = extractVideos(post.value).find((item) => item.id === videoId);
  if (video === undefined) {
    return { ok: false, error: { kind: "video-not-found", videoId } };
  }
  return { ok: true, value: video };
}
