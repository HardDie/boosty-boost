import { parsePostUrl } from "../boosty/url";
import { BOOSTY_HOST } from "../shared/match";
import type { PlayerTarget } from "./types";

/**
 * Root of one Boosty video player (preview or loaded `vk-video-player`).
 * CSS-module hashes change per build, so match the stable prefix only.
 * The `_root_` part skips the inner `_preview_` and `_playButton_` nodes.
 */
export const PLAYER_ROOT_SELECTOR = 'div[class*="VideoPlayerContainer-scss--module_root_"]';

/** Video block wrapper; its id is `video-<ok_video block id>`. */
export const VIDEO_BLOCK_SELECTOR = '[id^="video-"]';

/** Post element; carries the post UUID in `data-post-id`. */
export const POST_ROOT_SELECTOR = '[data-post-id], div[class*="Post-scss--module_root_"]';

/** Links to a post page inside a post (feed header date, comment links). */
export const POST_LINK_SELECTOR = 'a[href*="/posts/"]';

/** Attribute that marks our host element; detection skips it. */
export const HOST_ATTRIBUTE = "data-boosty-boost-host";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BLOG = /^[A-Za-z0-9_.-]+$/;
const VIDEO_ID_PREFIX = "video-";

/** First path segments of boosty.to that are not blogs. */
const RESERVED_PATHS: ReadonlySet<string> = new Set(["app", "auth", "search", "feed"]);

/** Lists player roots under `root` in document order, without our own nodes. */
export function findPlayerRoots(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(PLAYER_ROOT_SELECTOR)].filter(
    (el) => el.closest(`[${HOST_ATTRIBUTE}]`) === null,
  );
}

/** Reads the `ok_video` block id from the nearest `#video-<uuid>` wrapper. */
export function videoIdOf(player: Element): string | undefined {
  const id = player.closest(VIDEO_BLOCK_SELECTOR)?.id.slice(VIDEO_ID_PREFIX.length);
  return id !== undefined && UUID.test(id) ? id.toLowerCase() : undefined;
}

/** Reads the blog name from a `https://boosty.to/{blog}/...` page URL. */
export function blogFromPageUrl(pageUrl: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(pageUrl);
  } catch {
    return undefined;
  }
  if (parsed.hostname !== BOOSTY_HOST) {
    return undefined;
  }
  const first = parsed.pathname.split("/")[1] ?? "";
  return BLOG.test(first) && !RESERVED_PATHS.has(first.toLowerCase()) ? first : undefined;
}

function postIdOf(post: Element | null): string | undefined {
  const id = post?.getAttribute("data-post-id") ?? undefined;
  return id !== undefined && UUID.test(id) ? id.toLowerCase() : undefined;
}

function fromLinks(post: Element, pageUrl: string, postId: string | undefined) {
  for (const link of post.querySelectorAll(POST_LINK_SELECTOR)) {
    const href = link.getAttribute("href") ?? "";
    let absolute: string;
    try {
      absolute = new URL(href, pageUrl).toString();
    } catch {
      continue;
    }
    const ref = parsePostUrl(absolute);
    if (ref !== null && (postId === undefined || ref.postId === postId)) {
      return ref;
    }
  }
  return null;
}

/**
 * Maps a player root to its blog, post and video.
 * Order: post link in the post element, then `data-post-id` with the
 * blog from the page URL, then the page URL alone (post page).
 * Returns null when the post cannot be told.
 */
export function resolvePlayer(player: Element, pageUrl: string): PlayerTarget | null {
  const post = player.closest(POST_ROOT_SELECTOR);
  const postId = postIdOf(post);
  const videoId = videoIdOf(player);
  const withVideo = (blog: string, id: string): PlayerTarget =>
    videoId === undefined ? { blog, postId: id } : { blog, postId: id, videoId };

  const linked = post === null ? null : fromLinks(post, pageUrl, postId);
  if (linked !== null) {
    return withVideo(linked.blog, linked.postId);
  }
  const blog = blogFromPageUrl(pageUrl);
  if (postId !== undefined && blog !== undefined) {
    return withVideo(blog, postId);
  }
  const page = parsePostUrl(pageUrl);
  if (page !== null && (postId === undefined || page.postId === postId)) {
    return withVideo(page.blog, page.postId);
  }
  return null;
}

/** Tells whether two targets point to the same video. */
export function sameTarget(a: PlayerTarget, b: PlayerTarget): boolean {
  return a.blog === b.blog && a.postId === b.postId && a.videoId === b.videoId;
}
