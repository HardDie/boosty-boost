/** Progressive MP4 quality names used by Boosty `playerUrls[].type`. */
export type Mp4Quality =
  "tiny" | "lowest" | "low" | "medium" | "high" | "full_hd" | "quad_hd" | "ultra_hd";

/** One progressive MP4 file of a video. */
export interface Mp4Source {
  readonly quality: Mp4Quality;
  /** Nominal frame height in pixels, for example 720. */
  readonly height: number;
  readonly url: string;
}

/** Playable sources of one `ok_video` block. */
export interface VideoSource {
  /** Block id; stable across refetches of the post. */
  readonly id: string;
  /** OK.ru video id, when present. */
  readonly vid?: string;
  readonly title: string;
  /** Duration in seconds. */
  readonly duration: number;
  readonly width?: number;
  readonly height?: number;
  /** Poster image URL. */
  readonly preview?: string;
  /** Start offset in seconds set by the author; 0 when absent. */
  readonly timeCode: number;
  /** HLS master playlist URL. */
  readonly hls?: string;
  /** DASH manifest URL. */
  readonly dash?: string;
  /** Progressive MP4 files, sorted from lowest to highest quality. */
  readonly mp4: readonly Mp4Source[];
  /** Second CDN host to retry with, for example `vd363.okcdn.ru`. */
  readonly failoverHost?: string;
}

/** Blog name and post id taken from a post page URL. */
export interface PostRef {
  readonly blog: string;
  readonly postId: string;
}

/** Why a Boosty API call failed. */
export type BoostyError =
  | { readonly kind: "network"; readonly message: string }
  | { readonly kind: "aborted" }
  | { readonly kind: "http"; readonly status: number; readonly statusText: string }
  | { readonly kind: "invalid-payload"; readonly message: string }
  | { readonly kind: "video-not-found"; readonly videoId: string }
  /** The viewer may not see the post: `hasAccess: false`, or 401 twice. */
  | { readonly kind: "no-access" };

/** Outcome of a Boosty API call; errors are values, never thrown. */
export type BoostyResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: BoostyError };

/** `fetch` shape the client needs; `globalThis.fetch` fits. */
export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

/** Injected dependencies of the API client. */
export interface BoostyApiDeps {
  readonly fetch: FetchFn;
  /** Cancels the request; yields an `aborted` error. */
  readonly signal?: AbortSignal;
  /** Overrides `https://api.boosty.to`; for tests. */
  readonly apiBase?: string;
  /**
   * The viewer's access token, read at each call; null when anonymous.
   * Defaults to the `auth` cookie of the page.
   */
  readonly getAccessToken?: () => string | null;
  /** Wait before the 401 retry when the token did not change; default 1000 ms. */
  readonly authRetryDelayMs?: number;
}
