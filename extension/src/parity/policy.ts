import type { RecoveryConfig } from "../player/recovery/types";

/** Request rules for the player (roadmap step 7); see ADR 009. */
export interface RequestPolicy {
  /** Stream the player plays; `dash` is what the original uses on Chrome. */
  readonly preferredStream: "hls";
  /** Used when MSE or the HLS URL is missing (ADR 002). */
  readonly fallbackStream: "mp4";
  /** Seconds buffered ahead of the playhead. The original keeps ~55-65 s. */
  readonly maxBufferAheadSec: number;
  /** Never fetch media of two qualities at the same time. */
  readonly parallelQualityFetch: false;
  /** Fetch only after the viewer presses play. */
  readonly loadBeforePlay: false;
  /** Cap quality to the player size, like the original. */
  readonly capQualityToPlayerSize: true;
  /** Add no custom headers or cookies to CDN requests. */
  readonly customCdnHeaders: false;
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
  preferredStream: "hls",
  fallbackStream: "mp4",
  maxBufferAheadSec: 60,
  parallelQualityFetch: false,
  loadBeforePlay: false,
  capQualityToPlayerSize: true,
  customCdnHeaders: false,
  mediaRetries: 2,
  playlistRetries: 1,
  retryDelayMs: 1000,
  maxRetryDelayMs: 8000,
};

/** hls.js retry block; names match hls.js `LoadPolicy`. */
export interface HlsRetry {
  readonly maxNumRetry: number;
  readonly retryDelayMs: number;
  readonly maxRetryDelayMs: number;
}

/** hls.js `LoaderConfig` block. */
export interface HlsLoadPolicy {
  readonly default: {
    readonly maxTimeToFirstByteMs: number;
    readonly maxLoadTimeMs: number;
    readonly timeoutRetry: HlsRetry;
    readonly errorRetry: HlsRetry;
  };
}

/** The hls.js options step 7 must pass; plain data, no hls.js import. */
export interface HlsRequestConfig {
  readonly autoStartLoad: boolean;
  readonly startFragPrefetch: boolean;
  readonly testBandwidth: boolean;
  readonly capLevelToPlayerSize: boolean;
  readonly maxBufferLength: number;
  readonly maxMaxBufferLength: number;
  readonly fragLoadPolicy: HlsLoadPolicy;
  readonly playlistLoadPolicy: HlsLoadPolicy;
  readonly manifestLoadPolicy: HlsLoadPolicy;
}

function loadPolicy(
  retries: number,
  policy: RequestPolicy,
  firstByteMs: number,
  loadMs: number,
): HlsLoadPolicy {
  const retry: HlsRetry = {
    maxNumRetry: retries,
    retryDelayMs: policy.retryDelayMs,
    maxRetryDelayMs: policy.maxRetryDelayMs,
  };
  return {
    default: {
      maxTimeToFirstByteMs: firstByteMs,
      maxLoadTimeMs: loadMs,
      timeoutRetry: retry,
      errorRetry: retry,
    },
  };
}

/** Maps the policy to hls.js options. */
export function hlsRequestConfig(policy: RequestPolicy = REQUEST_POLICY): HlsRequestConfig {
  return {
    autoStartLoad: policy.loadBeforePlay,
    startFragPrefetch: false,
    testBandwidth: false,
    capLevelToPlayerSize: policy.capQualityToPlayerSize,
    maxBufferLength: policy.maxBufferAheadSec,
    maxMaxBufferLength: policy.maxBufferAheadSec,
    fragLoadPolicy: loadPolicy(policy.mediaRetries, policy, 10_000, 120_000),
    playlistLoadPolicy: loadPolicy(policy.playlistRetries, policy, 10_000, 20_000),
    manifestLoadPolicy: loadPolicy(policy.playlistRetries, policy, 10_000, 20_000),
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
