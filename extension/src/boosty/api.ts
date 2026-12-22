import * as v from "valibot";

import { cookieAccessToken } from "./auth";
import { type Post, PostSchema } from "./schema";
import type { BoostyApiDeps, BoostyError, BoostyResult, VideoSource } from "./types";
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

/** Wait before the 401 retry when the cookie still holds the same token. */
export const AUTH_RETRY_DELAY_MS = 1000;

type Sent =
  | { readonly ok: true; readonly response: Response }
  | { readonly ok: false; readonly error: BoostyError };

/** Resolves true after `ms`, false at once when the signal fires. */
function wait(ms: number, signal: AbortSignal | undefined): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted === true) {
      resolve(false);
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function send(url: string, token: string | null, deps: BoostyApiDeps): Promise<Sent> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token !== null) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  const init: RequestInit = { method: "GET", headers };
  if (deps.signal !== undefined) {
    init.signal = deps.signal;
  }
  try {
    return { ok: true, response: await deps.fetch(url, init) };
  } catch (error) {
    if (isAbort(error, deps.signal)) {
      return { ok: false, error: { kind: "aborted" } };
    }
    // Never the error object itself: only its message, which holds no header.
    return { ok: false, error: { kind: "network", message: describe(error) } };
  }
}

/**
 * Sends the post call with the viewer's token, as Boosty's site does.
 * On 401 it reads the token again and retries once (ADR 004, item 10).
 */
async function sendWithAuth(url: string, deps: BoostyApiDeps): Promise<Sent> {
  const getToken = deps.getAccessToken ?? cookieAccessToken;
  const token = getToken();
  const first = await send(url, token, deps);
  if (!first.ok || first.response.status !== 401) {
    return first;
  }
  let fresh = getToken();
  if (fresh === token) {
    // The site refreshes the token on its own 401; give it a moment.
    if (!(await wait(deps.authRetryDelayMs ?? AUTH_RETRY_DELAY_MS, deps.signal))) {
      return { ok: false, error: { kind: "aborted" } };
    }
    fresh = getToken();
  }
  const second = await send(url, fresh, deps);
  if (second.ok && second.response.status === 401) {
    return { ok: false, error: { kind: "no-access" } };
  }
  return second;
}

/**
 * Fetches and validates one post.
 * Sends `Authorization: Bearer <token>` when the viewer is signed in.
 * `hasAccess: false` is a `no-access` error.
 * Never throws: every failure is a typed `BoostyError`.
 */
export async function fetchPost(
  blog: string,
  postId: string,
  deps: BoostyApiDeps,
): Promise<BoostyResult<Post>> {
  const sent = await sendWithAuth(postApiUrl(blog, postId, deps.apiBase), deps);
  if (!sent.ok) {
    return sent;
  }
  const { response } = sent;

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
  if (parsed.output.hasAccess === false) {
    return { ok: false, error: { kind: "no-access" } };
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
