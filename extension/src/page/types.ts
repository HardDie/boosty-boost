import type { FetchFn } from "../boosty/types";

/** What a found Boosty player plays. */
export interface PlayerTarget {
  readonly blog: string;
  readonly postId: string;
  /** `ok_video` block id; absent when the page does not show it. */
  readonly videoId?: string;
}

/** A Boosty player root on the page and what it plays. */
export interface FoundPlayer {
  readonly element: HTMLElement;
  readonly target: PlayerTarget;
}

/** Stops a watcher or observer; safe to call twice. */
export type Unsubscribe = () => void;

/** Why Boosty's own player stays: `no-access` or `no-video` (roadmap step 26). */
export type KeepReason = "no-access" | "no-video";

/** What a renderer gets for one replaced player. */
export interface RenderOptions {
  readonly target: PlayerTarget;
  readonly fetch: FetchFn;
  /** Fires when the mount goes away; the renderer must free everything then. */
  readonly signal: AbortSignal;
  /**
   * Runs when the viewer asks for Boosty's own player.
   * `position` is where ours is, in seconds; the original starts there.
   */
  readonly onUseOriginal: (position?: number) => void;
  /**
   * Runs when ours cannot play this player: no access, or no playable video.
   * Boosty's player comes back at once, with no error box and no return button.
   */
  readonly onKeepOriginal: (reason: KeepReason) => void;
  /** Where to start, in seconds, ahead of the saved position (UC-08 1a). */
  readonly startAt?: number;
  /** Overrides the API origin; for tests. */
  readonly apiBase?: string;
  /** The viewer's token for post API calls; defaults to the `auth` cookie. */
  readonly getAccessToken?: () => string | null;
}

/** Fills the shadow root of a mount; the placeholder or the real player. */
export type PlayerRenderer = (shadow: ShadowRoot, options: RenderOptions) => unknown;
