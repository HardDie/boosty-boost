/**
 * When to use the backup video server (`failoverHost`, roadmap step 23).
 *
 * Pure: the session feeds it events with a time and runs the switch it returns.
 * Only one server is used at a time; it never probes both (ADR 009).
 * See ADR 005 (ladder) and ADR 010 (slow download, manual choice).
 */
import { COMFORT_BUFFER_SEC, type HealthLevel } from "../stats/health";

/** The two CDN hosts of a video. */
export type ServerName = "main" | "backup";

/** Why the server changed; the session words the toast and log from it. */
export type SwitchReason =
  /** Network failures went on after a link refresh (ADR 005 ladder). */
  | "network"
  /** Download stayed slower than playback on the main server. */
  | "slow"
  /** The backup was slow too; back to main for good. */
  | "slowRevert"
  /** Fresh links: the main server gets another chance. */
  | "refresh"
  /** The viewer picked the server. */
  | "manual";

/** A switch the session must make. */
export interface Switch {
  readonly server: ServerName;
  readonly reason: SwitchReason;
}

/** Slow samples are judged over this window, ms. */
export const SLOW_WINDOW_MS = 20_000;
/** Share of slow samples in a full window that counts as slow. */
export const SLOW_SHARE = 0.8;
/** At most one automatic slow switch per this long, ms. */
export const AUTO_COOLDOWN_MS = 10 * 60_000;

interface Sample {
  readonly at: number;
  readonly slow: boolean;
}

export interface BackupState {
  readonly active: ServerName;
  /** The viewer chose a server; nothing switches by itself any more. */
  readonly manual: boolean;
  /** Samples of the last {@link SLOW_WINDOW_MS}, oldest first. */
  readonly samples: readonly Sample[];
  /** Time of the first sample since the window started over. */
  readonly windowStart: number | undefined;
  /** Time of the last automatic slow switch. */
  readonly autoAt: number | undefined;
  /** On backup after a slow switch, still being judged. */
  readonly trial: boolean;
  /** The backup was slow too: no more slow switches for this video. */
  readonly autoOff: boolean;
}

export type BackupEvent =
  /** The recovery machine scheduled a retry; `afterRefresh` once the link refresh attempt is past. */
  | { readonly type: "retry"; readonly afterRefresh: boolean }
  /** Fresh links are in place. */
  | { readonly type: "linksRefreshed" }
  /** The viewer picked a server. */
  | { readonly type: "manual"; readonly server: ServerName }
  /** One stats sample while the viewer wants playback. */
  | { readonly type: "sample"; readonly slow: boolean }
  /** Paused, loading or recovering: the window starts over. */
  | { readonly type: "idle" };

export interface BackupResult {
  readonly state: BackupState;
  readonly switchTo?: Switch;
}

/** What makes a stats sample slow. */
export interface SlowInput {
  readonly level: HealthLevel;
  readonly bufferedAhead: number;
  /** The engine waits for data, or a stall reload has not played yet. */
  readonly waiting: boolean;
}

/** Red health without a comfortable buffer, or waiting for data. */
export function isSlowSample(input: SlowInput): boolean {
  return input.waiting || (input.level === "red" && input.bufferedAhead < COMFORT_BUFFER_SEC);
}

export function createBackupState(): BackupState {
  return {
    active: "main",
    manual: false,
    samples: [],
    windowStart: undefined,
    autoAt: undefined,
    trial: false,
    autoOff: false,
  };
}

function switched(state: BackupState, next: Partial<BackupState>, to: Switch): BackupResult {
  return {
    state: { ...state, ...next, active: to.server, samples: [], windowStart: undefined },
    switchTo: to,
  };
}

/** True when sampling ran a whole window and enough samples in it are slow. */
function windowSlow(state: BackupState, now: number): boolean {
  const { samples, windowStart } = state;
  if (windowStart === undefined || samples.length === 0 || now - windowStart < SLOW_WINDOW_MS) {
    return false;
  }
  const slow = samples.filter((sample) => sample.slow).length;
  return slow / samples.length >= SLOW_SHARE;
}

function onSample(state: BackupState, slow: boolean, now: number): BackupResult {
  const samples = [...state.samples, { at: now, slow }].filter(
    (sample) => sample.at >= now - SLOW_WINDOW_MS,
  );
  const next = { ...state, samples, windowStart: state.windowStart ?? now };
  if (state.manual || state.autoOff) {
    return { state: next };
  }
  const isSlow = windowSlow(next, now);
  if (state.trial) {
    if (isSlow) {
      return switched(
        next,
        { trial: false, autoOff: true },
        { server: "main", reason: "slowRevert" },
      );
    }
    const judged = state.autoAt !== undefined && now - state.autoAt >= SLOW_WINDOW_MS && !slow;
    return { state: judged ? { ...next, trial: false } : next };
  }
  const cooled = state.autoAt === undefined || now - state.autoAt >= AUTO_COOLDOWN_MS;
  if (state.active === "main" && isSlow && cooled) {
    return switched(next, { trial: true, autoAt: now }, { server: "backup", reason: "slow" });
  }
  return { state: next };
}

/** The next state after one event, and the switch to make, if any. */
export function nextBackup(state: BackupState, event: BackupEvent, now: number): BackupResult {
  switch (event.type) {
    case "retry":
      if (!state.manual && event.afterRefresh && state.active === "main") {
        return switched(state, { trial: false }, { server: "backup", reason: "network" });
      }
      return { state };
    case "linksRefreshed":
      if (!state.manual && state.active === "backup") {
        return switched(state, { trial: false }, { server: "main", reason: "refresh" });
      }
      return { state };
    case "manual":
      if (event.server === state.active) {
        return { state: { ...state, manual: true, trial: false } };
      }
      return switched(
        state,
        { manual: true, trial: false },
        { server: event.server, reason: "manual" },
      );
    case "sample":
      return onSample(state, event.slow, now);
    case "idle":
      return {
        state:
          state.windowStart === undefined
            ? state
            : { ...state, samples: [], windowStart: undefined },
      };
  }
}
