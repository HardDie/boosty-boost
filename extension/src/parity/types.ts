import type { FetchFn } from "../boosty/types";
import type { Clock } from "../storage/clock";

/** The video and page the pings describe; see ADR 009. */
export interface ParityVideo {
  /** Boosty block id of the `ok_video`, a UUID. */
  readonly videoId: string;
  /** OK.ru video id (`vid`), when present. */
  readonly vid?: string;
  /** Post id, a UUID. */
  readonly postId: string;
  /** Blog name from the URL, for example `pixel_devil`. */
  readonly blog: string;
  /** Duration in seconds from the post API. */
  readonly duration: number;
}

/** Who is watching, as Boosty's own stats send it. */
export interface ParityViewer {
  /** `_clientId` from boosty.to local storage; sent as `X-From-Id`. */
  readonly clientId: string | null;
  /** Signed-in user id; null when anonymous. */
  readonly userId: number | null;
  /** `X-Locale` value, for example `en_US`; omitted when null. */
  readonly locale: string | null;
  /** Bearer token for the timecode call; null when anonymous. */
  readonly accessToken: () => string | null;
}

/** `navigator.sendBeacon` shape. */
export type BeaconFn = (url: string, body: URLSearchParams) => boolean;

/** Injected I/O of the parity client. */
export interface ParityDeps {
  readonly fetch: FetchFn;
  readonly beacon: BeaconFn;
  readonly clock: Clock;
  /** Overrides `https://api.boosty.to`; for tests. */
  readonly apiBase?: string;
  /** Called when a ping fails; pings never retry. */
  readonly onError?: (what: string, error: unknown) => void;
}

/** Boosty `founder_client_info` video actions we reproduce. */
export type VideoAction =
  | "VIDEO_STARTED"
  | "VIDEO_RESUMED"
  | "VIDEO_PAUSED"
  | "VIDEO_ENDED"
  | "VIDEO_REWOUND"
  | "VIDEO_PROGRESS";

/** One `founder_client_info` item, already in wire (snake case) form. */
export interface ClientInfoItem {
  readonly app_id: "web";
  readonly app_version: string;
  readonly from_id: string | null;
  readonly referer: string;
  readonly referer_type: string;
  readonly action: VideoAction;
  readonly user_id: number | null;
  readonly email: null;
  readonly blog_url: string;
  readonly url: string;
  readonly data0: string;
  readonly data1: string;
  readonly data2: string;
  readonly data3?: string;
  readonly data4: string;
}

/** Engine-agnostic hooks the player calls; see ADR 009. */
export interface ParityClient {
  /** Playback will start at `currentTime`; call before the first `onPlay` of a resume. */
  onResumeAt(currentTime: number): void;
  /** Playback starts or resumes (viewer or autoplay). */
  onPlay(): void;
  /** A `timeupdate`; `currentTime` in seconds. */
  onProgress(currentTime: number): void;
  /** The viewer paused. Not for the player's own reloads. */
  onPause(): void;
  /** The viewer seeked from `from` to `to`, in seconds. */
  onSeek(from: number, to: number): void;
  /** Playback reached the end. */
  onEnded(): void;
  /** The page hides or unloads; sends queued stats with a beacon. */
  flush(): void;
  /** The player goes away: saves the position, stops timers, flushes. */
  dispose(): void;
}
