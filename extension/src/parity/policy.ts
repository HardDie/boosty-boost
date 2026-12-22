import type { RecoveryConfig } from "../player/recovery/types";

/** Stream kinds of an `ok_video` block. */
export type StreamKind = "dash" | "hls" | "mp4";

/** Request rules for the player (roadmap step 7); see ADR 009 and ADR 010. */
export interface RequestPolicy {
  /** Stream the player plays; `dash` is what the original uses on Chrome. */
  readonly preferredStream: "dash";
  /** Tried in order when the preferred stream cannot play (ADR 010). */
  readonly fallbackStreams: readonly StreamKind[];
  /** Seconds buffered ahead of the playhead. The original keeps ~55-65 s. */
  readonly maxBufferAheadSec: number;
  /** Seconds buffered before playback starts or resumes after a stall. */
  readonly startBufferSec: number;
  /** Never fetch media of two qualities at the same time. */
  readonly parallelQualityFetch: false;
  /** Fetch only after the viewer presses play. */
  readonly loadBeforePlay: false;
  /** Cap quality to the player size, like the original. */
  readonly capQualityToPlayerSize: true;
  /** Add no custom headers or cookies to CDN requests. */
  readonly customCdnHeaders: false;
  /** Byte ranges go in the `bytes=A-B` query param, not a `Range` header. */
  readonly byteRangeAsQuery: true;
  /** Retries per media request inside the engine. */
  readonly mediaRetries: number;
  /** Retries per playlist request inside the engine. */
  readonly playlistRetries: number;
  /** First engine retry delay, ms; doubles per retry. */
  readonly retryDelayMs: number;
  /** Cap of the engine retry delay, ms. */
  readonly maxRetryDelayMs: number;
}

export const REQUEST_POLICY: RequestPolicy = {
  preferredStream: "dash",
  fallbackStreams: ["hls", "mp4"],
  maxBufferAheadSec: 60,
  startBufferSec: 2,
  parallelQualityFetch: false,
  loadBeforePlay: false,
  capQualityToPlayerSize: true,
  customCdnHeaders: false,
  byteRangeAsQuery: true,
  mediaRetries: 2,
  playlistRetries: 1,
  retryDelayMs: 1000,
  maxRetryDelayMs: 8000,
};

/** Shaka `RetryParameters`; times in ms. */
export interface ShakaRetry {
  /** Total attempts, the first one included. */
  readonly maxAttempts: number;
  readonly baseDelay: number;
  readonly backoffFactor: number;
  readonly fuzzFactor: number;
  readonly timeout: number;
  readonly stallTimeout: number;
  readonly connectionTimeout: number;
}

/** The Shaka options the player must pass; plain data, no Shaka import. */
export interface ShakaRequestConfig {
  readonly streaming: {
    readonly bufferingGoal: number;
    readonly rebufferingGoal: number;
    readonly bufferBehind: number;
    /** 0: no segment prefetch beyond the buffering goal. */
    readonly segmentPrefetchLimit: number;
    /** 0: a failed stream is not swapped for another quality; ADR 005 decides. */
    readonly maxDisabledTime: number;
    readonly retryParameters: ShakaRetry;
  };
  readonly manifest: {
    readonly retryParameters: ShakaRetry;
    readonly dash: { readonly ignoreMinBufferTime: boolean };
  };
  readonly abr: {
    readonly enabled: boolean;
    readonly restrictToElementSize: boolean;
  };
}

/** Largest delay of `retries` doubling retries from `policy.retryDelayMs`. */
function lastRetryDelay(retries: number, policy: RequestPolicy): number {
  return policy.retryDelayMs * 2 ** Math.max(0, retries - 1);
}

function retryParameters(retries: number, policy: RequestPolicy, timeoutMs: number): ShakaRetry {
  return {
    maxAttempts: retries + 1,
    baseDelay: policy.retryDelayMs,
    // Doubling stays under the cap for the small retry counts we use.
    backoffFactor: lastRetryDelay(retries, policy) <= policy.maxRetryDelayMs ? 2 : 1,
    fuzzFactor: 0.2,
    timeout: timeoutMs,
    stallTimeout: 10_000,
    connectionTimeout: 10_000,
  };
}

/** Maps the policy to Shaka options. */
export function shakaConfig(policy: RequestPolicy = REQUEST_POLICY): ShakaRequestConfig {
  return {
    streaming: {
      bufferingGoal: policy.maxBufferAheadSec,
      rebufferingGoal: policy.startBufferSec,
      bufferBehind: 30,
      segmentPrefetchLimit: 0,
      maxDisabledTime: 0,
      retryParameters: retryParameters(policy.mediaRetries, policy, 120_000),
    },
    manifest: {
      retryParameters: retryParameters(policy.playlistRetries, policy, 20_000),
      // The manifest asks for 12 s before start; the original starts sooner.
      dash: { ignoreMinBufferTime: true },
    },
    abr: { enabled: true, restrictToElementSize: policy.capQualityToPlayerSize },
  };
}

/**
 * Worst-case media requests for one broken spot before the overlay.
 * Each machine attempt (ADR 005) lets the engine retry `mediaRetries` times.
 */
export function worstCaseMediaRequests(
  recovery: Pick<RecoveryConfig, "maxAttempts">,
  policy: RequestPolicy = REQUEST_POLICY,
): number {
  return (recovery.maxAttempts + 1) * (policy.mediaRetries + 1);
}
