/**
 * Buffer health indicator (UC-05, ADR 010 item 17).
 *
 * Pure: it folds the once-a-second `stats` samples into a level.
 * Two kinds of hysteresis keep it from flickering:
 * 1. Each speed level has a higher bar to enter than to stay.
 * 2. A worse level shows at once.
 * 3. A better level, the first one too, waits {@link UPGRADE_SAMPLES} samples.
 *    It then shows the worst level of those samples.
 */

/** `unknown` until both the speed and the bitrate are known. */
export type HealthLevel = "unknown" | "green" | "yellow" | "red";

/** Weight of the newest speed sample in the moving average (half-life about 2 s). */
export const SPEED_EWMA_ALPHA = 0.3;
/** Speed / bitrate needed to turn green. */
export const GREEN_ENTER_RATIO = 1.5;
/** Green stays while speed / bitrate is at least this. */
export const GREEN_EXIT_RATIO = 1.3;
/** Speed / bitrate below this is red: slower than playback. */
export const RED_ENTER_RATIO = 1;
/** Red needs at least this speed / bitrate to leave. */
export const RED_EXIT_RATIO = 1.1;
/** Buffer ahead below this, seconds, while it shrinks, is red. */
export const RED_BUFFER_SEC = 5;
/** Buffer ahead below this, seconds, while it shrinks, is at most yellow. */
export const YELLOW_BUFFER_SEC = 15;
/** The buffer shrinks when it lost more than this, seconds, since the last sample. */
export const DRAIN_STEP_SEC = 0.25;
/** Samples a better level waits before it shows. */
export const UPGRADE_SAMPLES = 3;
/** A buffer at least this long, seconds, softens a near miss of the bitrate. */
export const COMFORT_BUFFER_SEC = 30;
/** Speed / bitrate of at least this, with a comfortable buffer, is yellow, not red. */
export const NEAR_RATIO = 0.5;

/** One `stats` sample; numbers as in `PlayerStats`. */
export interface HealthSample {
  /** Download speed estimate, bits per second; NaN when unknown. */
  readonly estimatedBandwidth: number;
  /** Bitrate of the playing stream, bits per second; NaN when unknown. */
  readonly streamBandwidth: number;
  /** Seconds buffered ahead of the playhead. */
  readonly bufferedAhead: number;
}

export interface HealthState {
  /** The level to show. */
  readonly level: HealthLevel;
  /** Smoothed download speed, bits per second; NaN until the first sample. */
  readonly speed: number;
  /** Buffer ahead of the last sample, seconds. */
  readonly lastAhead: number | undefined;
  /** Worst of the better levels seen in a row, and how many samples that run has. */
  readonly pending: HealthLevel | undefined;
  readonly pendingCount: number;
}

export const INITIAL_HEALTH: HealthState = Object.freeze({
  level: "unknown",
  speed: Number.NaN,
  lastAhead: undefined,
  pending: undefined,
  pendingCount: 0,
});

/** `unknown` ranks worst, so the first known level waits like an upgrade. */
const RANK: Readonly<Record<HealthLevel, number>> = { green: 1, yellow: 2, red: 3, unknown: 4 };

function known(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/** Exponentially weighted moving average; NaN `previous` starts it at `sample`. */
export function ewma(previous: number, sample: number, alpha: number = SPEED_EWMA_ALPHA): number {
  if (!Number.isFinite(sample)) {
    return previous;
  }
  return Number.isFinite(previous) ? previous + alpha * (sample - previous) : sample;
}

/** Level from speed / bitrate, with entry and exit bars around the current level. */
export function speedLevel(ratio: number, current: HealthLevel): Exclude<HealthLevel, "unknown"> {
  if (ratio < RED_ENTER_RATIO || (current === "red" && ratio < RED_EXIT_RATIO)) {
    return "red";
  }
  if (ratio >= GREEN_ENTER_RATIO || (current === "green" && ratio >= GREEN_EXIT_RATIO)) {
    return "green";
  }
  return "yellow";
}

/** Level from the buffer: only a small and shrinking buffer counts. */
export function bufferLevel(
  ahead: number,
  lastAhead: number | undefined,
): Exclude<HealthLevel, "unknown"> {
  const draining = lastAhead !== undefined && lastAhead - ahead > DRAIN_STEP_SEC;
  if (!draining) {
    return "green";
  }
  if (ahead < RED_BUFFER_SEC) {
    return "red";
  }
  return ahead < YELLOW_BUFFER_SEC ? "yellow" : "green";
}

function worse(a: HealthLevel, b: HealthLevel): HealthLevel {
  return RANK[a] >= RANK[b] ? a : b;
}

/** The next state after one sample. */
export function updateHealth(state: HealthState, sample: HealthSample): HealthState {
  const speed = ewma(state.speed, sample.estimatedBandwidth);
  const ahead = Number.isFinite(sample.bufferedAhead) ? Math.max(0, sample.bufferedAhead) : 0;
  const base = { speed, lastAhead: ahead };
  if (!known(speed) || !known(sample.streamBandwidth)) {
    return { ...base, level: "unknown", pending: undefined, pendingCount: 0 };
  }
  const ratio = speed / sample.streamBandwidth;
  let bySpeed = speedLevel(ratio, state.level);
  // Shaka's estimate is noisy and runs low once the buffer is full.
  // A buffer that really drains turns red through `bufferLevel` later.
  if (bySpeed === "red" && ratio >= NEAR_RATIO && ahead >= COMFORT_BUFFER_SEC) {
    bySpeed = "yellow";
  }
  const target = worse(bySpeed, bufferLevel(ahead, state.lastAhead));
  if (RANK[target] >= RANK[state.level]) {
    return { ...base, level: target, pending: undefined, pendingCount: 0 };
  }
  const pending = state.pending === undefined ? target : worse(state.pending, target);
  const pendingCount = state.pendingCount + 1;
  if (pendingCount >= UPGRADE_SAMPLES) {
    return { ...base, level: pending, pending: undefined, pendingCount: 0 };
  }
  return { ...base, level: state.level, pending, pendingCount };
}

/** Short text of a level: an icon and a word, so color is not the only cue. */
export interface HealthLabel {
  readonly icon: string;
  readonly text: string;
  /** Advice under the line; empty when there is none. */
  readonly hint: string;
}

export const HEALTH_LABELS: Readonly<Record<HealthLevel, HealthLabel>> = {
  unknown: { icon: "…", text: "Measuring", hint: "" },
  green: { icon: "✓", text: "Good", hint: "" },
  yellow: { icon: "!", text: "Close", hint: "Download speed is close to the bitrate: may stall" },
  red: {
    icon: "✕",
    text: "Slow",
    hint: "Slower than playback: lower the quality or pause to buffer",
  },
};
