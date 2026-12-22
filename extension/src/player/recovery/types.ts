/**
 * Types of the playback recovery state machine.
 *
 * The machine is engine-agnostic: an adapter maps engine events (hls.js,
 * `<video>`, `navigator.onLine`, timers) to {@link RecoveryEvent} and runs the
 * returned {@link RecoveryAction} commands. See ADR 005.
 */

/** Machine phases. */
export type Phase =
  /** Source is loading; nothing played yet. */
  | "loading"
  /** Media is playing. */
  | "playing"
  /** Viewer paused; the source is fine. */
  | "paused"
  /** Watchdog saw no progress; the source was reloaded and we wait for playback. */
  | "stalled"
  /** A recovery step is running or scheduled; see {@link Pending}. */
  | "recovering"
  /** Browser is offline; retries wait for `online`. */
  | "offline"
  /** Recovery gave up; only `userRetry` or `online` start again. */
  | "failed";

/** What happens when a scheduled retry timer fires. */
export type RetryStep = "reloadSource" | "refreshLinks";

/** What a recovering or stalled machine waits for. */
export type Pending =
  /** A `scheduleRetry` timer is running. */
  | { readonly kind: "timer"; readonly timerId: number; readonly then: RetryStep }
  /** A `refreshLinks` request is running. */
  | { readonly kind: "links" }
  /** A `reloadSource` was issued; waiting for playback. */
  | { readonly kind: "source" }
  /** A media recovery step was issued; waiting for playback. */
  | { readonly kind: "media" };

/** One media segment, as far as the adapter knows it. */
export interface SegmentRef {
  /** Segment number in the playlist (sequence number), when known. */
  readonly index?: number | undefined;
  /** Start time of the segment in seconds. */
  readonly start: number;
  /** Duration of the segment in seconds. */
  readonly duration: number;
  /** `video` or `audio`, when the adapter knows the failed append (roadmap step 22). */
  readonly contentType?: string | undefined;
}

/** Network failure kinds the adapter reports. */
export type NetworkErrorKind = "manifest" | "segment" | "timeout" | "other";

/** Input events. The adapter sends them; `ctx.now` gives their time. */
export type RecoveryEvent =
  /** Source is attached and the playlist parsed. */
  | { readonly type: "loaded"; readonly duration?: number | undefined }
  /** Media really plays (the `<video>` `playing` event). */
  | { readonly type: "playing" }
  /** Viewer asked to play. */
  | { readonly type: "play" }
  /** Viewer asked to pause. Pauses caused by our own reload must not be sent. */
  | { readonly type: "pause" }
  /** Current playback time, sent on `timeupdate` and on seeks. */
  | { readonly type: "progress"; readonly currentTime: number }
  /** Viewer seek target; kept as the position, not counted as progress. */
  | { readonly type: "seek"; readonly position: number }
  /** A network load failed. */
  | {
      readonly type: "networkError";
      readonly kind: NetworkErrorKind;
      readonly fatal: boolean;
      readonly httpStatus?: number | undefined;
      readonly host?: string | undefined;
      readonly segment?: SegmentRef | undefined;
      readonly detail?: string | undefined;
    }
  /** Decoding or buffering failed. */
  | {
      readonly type: "mediaError";
      readonly fatal: boolean;
      readonly position: number;
      readonly segment?: SegmentRef | undefined;
      readonly detail?: string | undefined;
    }
  /** Periodic watchdog tick (for example every second). */
  | { readonly type: "stallTick" }
  /** Browser went offline. */
  | { readonly type: "offline" }
  /** Browser is online again. */
  | { readonly type: "online" }
  /** A timer from `scheduleRetry` fired. */
  | { readonly type: "retryTimerFired"; readonly timerId: number }
  /** Fresh stream URLs are in place. */
  | { readonly type: "linksRefreshed" }
  /** Fetching fresh stream URLs failed. */
  | { readonly type: "linksRefreshFailed"; readonly reason?: string | undefined }
  /** Viewer pressed Retry. */
  | { readonly type: "userRetry" };

/** Error kinds shown to the viewer (ideas 3.5). */
export type ErrorKind = "network" | "manifest" | "expiredLink" | "media" | "stall" | "offline";

/** What the player does next, shown to the viewer. */
export type NextStep =
  | "retry"
  | "refreshLinks"
  | "reloadSource"
  | "recoverMedia"
  | "skipSegment"
  | "waitForNetwork"
  | "giveUp";

/** Technical details of an error, for the overlay and diagnostics. */
export interface ErrorDetails {
  /** Playback position in seconds where it failed. */
  readonly position: number;
  readonly httpStatus?: number | undefined;
  readonly host?: string | undefined;
  readonly segment?: SegmentRef | undefined;
  /** Raw engine detail, for example `fragLoadError`. */
  readonly detail?: string | undefined;
  /** Attempt number of the coming step, starting at 1. */
  readonly attempt?: number | undefined;
  readonly maxAttempts?: number | undefined;
  /** Delay before the next retry in milliseconds. */
  readonly retryInMs?: number | undefined;
  /** Where a skip jumped to, in seconds. */
  readonly skipTo?: number | undefined;
}

/** A user-facing error report. */
export interface ErrorReport {
  readonly kind: ErrorKind;
  /** True when the player gave up and waits for the viewer. */
  readonly fatal: boolean;
  readonly nextStep: NextStep;
  readonly details: ErrorDetails;
}

/** Log levels of the diagnostics log. */
export type LogLevel = "info" | "warn" | "error";

/** Output commands. The adapter runs them in order. */
export type RecoveryAction =
  /** Start a timer; send `retryTimerFired` with the same `timerId` when it ends. */
  | {
      readonly type: "scheduleRetry";
      readonly timerId: number;
      readonly delayMs: number;
      readonly attempt: number;
      readonly maxAttempts: number;
    }
  /** Tear down and load the source again at `position`. */
  | { readonly type: "reloadSource"; readonly position: number; readonly autoplay: boolean }
  /** Engine media recovery (hls.js `recoverMediaError`). */
  | { readonly type: "recoverMediaError" }
  /** hls.js `swapAudioCodec` followed by `recoverMediaError`. */
  | { readonly type: "swapAudioCodec" }
  /** Seek to `position` to jump over a broken part. */
  | {
      readonly type: "skipTo";
      readonly position: number;
      /** The engine still streams: a plain seek is enough, no reload. */
      readonly seek?: boolean | undefined;
    }
  /** Never append this segment's range again; the engine feeds no bytes for it. */
  | { readonly type: "dropSegment"; readonly segment: SegmentRef }
  /** Fetch fresh stream URLs; answer with `linksRefreshed` or `linksRefreshFailed`. */
  | { readonly type: "refreshLinks" }
  /** Show an error: a toast when not fatal, an overlay with Retry when fatal. */
  | ({ readonly type: "showError"; readonly summary: string } & ErrorReport)
  /** Hide the error shown before. */
  | { readonly type: "clearError" }
  /** Append a line to the diagnostics log. */
  | {
      readonly type: "log";
      readonly level: LogLevel;
      readonly message: string;
      readonly from: Phase;
      readonly to: Phase;
    };

/** One step of the media error ladder. */
export type MediaStep = "recoverMediaError" | "swapAudioCodec" | "reloadSource" | "skip";

/** Tunables. Use `createConfig` to get defaults. */
export interface RecoveryConfig {
  /** Attempts before giving up (network, stall and link refresh share them). */
  readonly maxAttempts: number;
  /** First retry delay in milliseconds. */
  readonly baseDelayMs: number;
  /** Upper bound of a retry delay in milliseconds. */
  readonly maxDelayMs: number;
  /** Jitter as a share of the delay, 0 to 1; 0.2 means ±20 %. */
  readonly jitter: number;
  /** At this network attempt the machine refreshes links instead of reloading. */
  readonly refreshLinksAtAttempt: number;
  /** HTTP statuses that mean "link expired". */
  readonly expiredStatuses: readonly number[];
  /** Link refreshes in a row before 403/410 is treated as a plain error. */
  readonly maxLinkRefreshes: number;
  /** No progress for this long while playing counts as a stall. */
  readonly stallTimeoutMs: number;
  /** Media errors closer than this, in seconds, are "at the same spot". */
  readonly sameSpotToleranceSec: number;
  /** Steps for the 1st, 2nd, … media error at one spot; the last repeats. */
  readonly mediaSteps: readonly MediaStep[];
  /** Skip length in seconds when the broken segment is unknown. */
  readonly skipFallbackSec: number;
  /** A skip always jumps at least this far, in seconds. */
  readonly minSkipSec: number;
  /** Media recoveries before giving up; reset after healthy playback. */
  readonly maxMediaRecoveries: number;
  /** Playing this far past an error spot, in seconds, counts as healthy. */
  readonly healthyPlaySec: number;
  /** Reloads of a known failed segment before it is marked bad. */
  readonly segmentRetries: number;
  /** A bad range is skipped once playback is this close to its start, in seconds. */
  readonly badSegmentLeadSec: number;
}

/** Media error memory: where errors happen and how often. */
export interface MediaErrorSpot {
  /** Position of the first error at this spot, in seconds. */
  readonly position: number;
  /** Errors at this spot so far. */
  readonly count: number;
  /** The failed segment, when known; errors then count per segment. */
  readonly segment?: SegmentRef | undefined;
}

/** Full machine state. Treat it as immutable. */
export interface RecoveryState {
  readonly phase: Phase;
  /** Only set while `recovering` or `stalled`. */
  readonly pending: Pending | null;
  /** Last known playback position in seconds. */
  readonly position: number;
  /** Media duration in seconds, when known. */
  readonly duration: number | null;
  /** Viewer wants playback; restored after every recovery. */
  readonly wantsPlay: boolean;
  /** `ctx.now` of the last position change or recovery start. */
  readonly lastProgressAt: number;
  /** Failed network, stall and link attempts in a row. */
  readonly attempt: number;
  /** Link refreshes in a row caused by 403/410. */
  readonly linkRefreshes: number;
  /** Media recoveries since the last healthy playback. */
  readonly mediaRecoveries: number;
  readonly mediaSpot: MediaErrorSpot | null;
  /** Segments that failed again after a retry; skipped when playback reaches them. */
  readonly badSegments: readonly SegmentRef[];
  /** Id for the next `scheduleRetry`; stale timers are ignored. */
  readonly nextTimerId: number;
  /** Phase to return to after `online` when nothing failed. */
  readonly resumePhase: Phase;
  /** Something failed before or during offline; reload after `online`. */
  readonly needsReload: boolean;
  /** An error toast or overlay is visible. */
  readonly errorShown: boolean;
}

/** Context injected into every transition, for determinism. */
export interface RecoveryContext {
  /** Current time in milliseconds. */
  readonly now: number;
  /** Random number in [0, 1), for jitter. */
  readonly random: () => number;
  readonly config: RecoveryConfig;
}

/** Result of one transition. */
export interface TransitionResult {
  readonly state: RecoveryState;
  readonly actions: readonly RecoveryAction[];
}
