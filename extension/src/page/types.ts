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
