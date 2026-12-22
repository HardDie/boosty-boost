import { BOOSTY_HOST } from "../shared/match";
import type { PostRef } from "./types";

const POST_PATH =
  /^\/([A-Za-z0-9_.-]+)\/posts\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const EXPIRES_PATH = /\/expires\/(\d+)(?:\/|$)/;
const DIGITS = /^\d+$/;

function tryParseUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/**
 * Reads `{ blog, postId }` from `https://boosty.to/{blog}/posts/{uuid}`.
 * Query and hash are ignored; the post id is lower-cased.
 * Returns null for any other URL.
 */
export function parsePostUrl(url: string): PostRef | null {
  const parsed = tryParseUrl(url);
  if (parsed?.protocol !== "https:" || parsed.hostname !== BOOSTY_HOST) {
    return null;
  }
  const match = POST_PATH.exec(parsed.pathname);
  const blog = match?.[1];
  const postId = match?.[2];
  if (blog === undefined || postId === undefined) {
    return null;
  }
  return { blog, postId: postId.toLowerCase() };
}

/**
 * Expiry of a signed CDN URL as a ms epoch, or null when unknown.
 * Reads the `expires` query param or the `/expires/<ms>/` path segment.
 */
export function getExpiry(url: string): number | null {
  const parsed = tryParseUrl(url);
  if (parsed === null) {
    return null;
  }
  const raw = parsed.searchParams.get("expires") ?? EXPIRES_PATH.exec(parsed.pathname)?.[1];
  if (raw === undefined || !DIGITS.test(raw)) {
    return null;
  }
  return Number(raw);
}

/**
 * Tells whether a signed URL expires within `marginMs` of `now`.
 * A URL without a known expiry is never reported as expired.
 */
export function isExpired(url: string, now: number, marginMs = 0): boolean {
  const expiry = getExpiry(url);
  return expiry !== null && expiry - marginMs <= now;
}

/**
 * Returns `url` with its host replaced by `host` (for `failoverHost`).
 * Returns `url` unchanged when either value is unusable.
 */
export function withFailoverHost(url: string, host: string): string {
  const parsed = tryParseUrl(url);
  const trimmed = host.trim();
  if (parsed === null || trimmed === "" || /[/?#@\s]/.test(trimmed)) {
    return url;
  }
  parsed.host = trimmed;
  return parsed.toString();
}
