import type { RecoveryConfig } from "./types";

/** Default tunables; see ADR 005. */
export const DEFAULT_CONFIG: RecoveryConfig = {
  maxAttempts: 10,
  baseDelayMs: 1000,
  maxDelayMs: 30_000,
  jitter: 0.2,
  refreshLinksAtAttempt: 3,
  expiredStatuses: [403, 410],
  maxLinkRefreshes: 2,
  stallTimeoutMs: 12_000,
  sameSpotToleranceSec: 1,
  mediaSteps: ["recoverMediaError", "reloadSource", "skip"],
  skipFallbackSec: 6,
  minSkipSec: 0.5,
  maxMediaRecoveries: 10,
  healthyPlaySec: 10,
  segmentRetries: 1,
  badSegmentLeadSec: 1,
};

/** Defaults with some values replaced. */
export function createConfig(overrides: Partial<RecoveryConfig> = {}): RecoveryConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

/**
 * Delay before retry number `attempt` (1-based).
 * Exponential from `baseDelayMs`, jittered by ±`jitter`, capped at `maxDelayMs`.
 * `random` returns a number in [0, 1).
 */
export function backoffDelay(
  attempt: number,
  config: RecoveryConfig,
  random: () => number,
): number {
  const exponent = Math.max(0, attempt - 1);
  const raw = Math.min(config.maxDelayMs, config.baseDelayMs * 2 ** exponent);
  const factor = 1 + config.jitter * (2 * random() - 1);
  return Math.round(Math.min(config.maxDelayMs, Math.max(0, raw * factor)));
}
