/**
 * Pure playback recovery state machine (ADR 005).
 *
 * `transition(state, event, ctx)` returns the next state and the commands the
 * adapter must run. No DOM, no engine, no timers: time and randomness come in
 * through `ctx`.
 */
import { backoffDelay } from "./config";
import { formatLogLine, summarize } from "./messages";
import type {
  ErrorDetails,
  ErrorKind,
  ErrorReport,
  LogLevel,
  MediaStep,
  NextStep,
  Phase,
  RecoveryAction,
  RecoveryContext,
  RecoveryEvent,
  RecoveryState,
  RetryStep,
  SegmentRef,
  TransitionResult,
} from "./types";

/** Position changes smaller than this, in seconds, are not progress. */
const PROGRESS_EPSILON_SEC = 0.001;
/** Segment starts closer than this, in seconds, are the same segment. */
const SEGMENT_EPSILON_SEC = 0.05;

type Step = TransitionResult;

/** Options for a fresh machine. */
export interface InitialStateOptions {
  /** Start position in seconds (resume point). */
  readonly position?: number;
  /** Start playing once loaded. */
  readonly autoplay?: boolean;
  /** `ctx.now` at creation. */
  readonly now?: number;
}

/** State of a machine that starts loading a source. */
export function createInitialState(options: InitialStateOptions = {}): RecoveryState {
  return {
    phase: "loading",
    pending: null,
    position: options.position ?? 0,
    duration: null,
    wantsPlay: options.autoplay ?? false,
    lastProgressAt: options.now ?? 0,
    attempt: 0,
    linkRefreshes: 0,
    mediaRecoveries: 0,
    mediaSpot: null,
    badSegments: [],
    nextTimerId: 1,
    resumePhase: "loading",
    needsReload: false,
    errorShown: false,
  };
}

function stay(state: RecoveryState): Step {
  return { state, actions: [] };
}

function showError(
  kind: ErrorKind,
  fatal: boolean,
  nextStep: NextStep,
  details: ErrorDetails,
): RecoveryAction {
  const report: ErrorReport = { kind, fatal, nextStep, details };
  return { type: "showError", summary: summarize(report), ...report };
}

function clearErrorActions(state: RecoveryState): RecoveryAction[] {
  return state.errorShown ? [{ type: "clearError" }] : [];
}

function reload(state: RecoveryState): RecoveryAction {
  return { type: "reloadSource", position: state.position, autoplay: state.wantsPlay };
}

/** Playback is fine again: reset network counters and hide the error. */
function recovered(state: RecoveryState, ctx: RecoveryContext, phase: Phase): Step {
  return {
    state: {
      ...state,
      phase,
      pending: null,
      attempt: 0,
      linkRefreshes: 0,
      lastProgressAt: ctx.now,
      errorShown: false,
    },
    actions: clearErrorActions(state),
  };
}

function fail(state: RecoveryState, kind: ErrorKind, details: ErrorDetails): Step {
  return {
    state: { ...state, phase: "failed", pending: null, errorShown: true },
    actions: [showError(kind, true, "giveUp", details)],
  };
}

/** Counts one more attempt and schedules a retry, or gives up. */
function retryOrFail(
  state: RecoveryState,
  ctx: RecoveryContext,
  kind: ErrorKind,
  details: ErrorDetails,
  wanted: RetryStep,
): Step {
  const { config } = ctx;
  const attempt = state.attempt + 1;
  if (attempt > config.maxAttempts) {
    return fail(state, kind, {
      ...details,
      attempt: state.attempt,
      maxAttempts: config.maxAttempts,
    });
  }
  const then: RetryStep = attempt === config.refreshLinksAtAttempt ? "refreshLinks" : wanted;
  const delayMs = backoffDelay(attempt, config, ctx.random);
  const timerId = state.nextTimerId;
  return {
    state: {
      ...state,
      phase: "recovering",
      pending: { kind: "timer", timerId, then },
      attempt,
      nextTimerId: timerId + 1,
      errorShown: true,
    },
    actions: [
      { type: "scheduleRetry", timerId, delayMs, attempt, maxAttempts: config.maxAttempts },
      showError(kind, false, then === "refreshLinks" ? "refreshLinks" : "retry", {
        ...details,
        attempt,
        maxAttempts: config.maxAttempts,
        retryInMs: delayMs,
      }),
    ],
  };
}

/** True while a timer or a link refresh is already running. */
function busy(state: RecoveryState): boolean {
  return state.pending?.kind === "timer" || state.pending?.kind === "links";
}

/** True when the machine waits for the source to play after a reload or media step. */
function awaitingPlayback(state: RecoveryState): boolean {
  return state.phase === "stalled" || (state.phase === "recovering" && !busy(state));
}

function watchdogActive(state: RecoveryState): boolean {
  if (!state.wantsPlay) {
    return false;
  }
  switch (state.phase) {
    case "loading":
    case "playing":
    case "paused":
    case "stalled":
      return true;
    case "recovering":
      return !busy(state);
    case "offline":
    case "failed":
      return false;
  }
}

function onLoaded(state: RecoveryState, duration: number | undefined): Step {
  const next = { ...state, duration: duration ?? state.duration };
  if (next.wantsPlay) {
    return stay(next);
  }
  if (next.phase === "loading") {
    return stay({ ...next, phase: "paused" });
  }
  if (next.phase === "recovering" && !busy(next)) {
    return {
      state: { ...next, phase: "paused", pending: null, errorShown: false },
      actions: clearErrorActions(next),
    };
  }
  return stay(next);
}

function onPlaying(state: RecoveryState, ctx: RecoveryContext): Step {
  const next = { ...state, wantsPlay: true };
  if (next.phase === "offline") {
    return stay({ ...next, resumePhase: "playing" });
  }
  if (busy(next)) {
    return stay(next);
  }
  return recovered(next, ctx, "playing");
}

function onPlay(state: RecoveryState, ctx: RecoveryContext): Step {
  return stay({ ...state, wantsPlay: true, lastProgressAt: ctx.now });
}

function onPause(state: RecoveryState): Step {
  const next = { ...state, wantsPlay: false };
  switch (next.phase) {
    case "playing":
    case "stalled":
      return {
        state: { ...next, phase: "paused", pending: null, errorShown: false },
        actions: clearErrorActions(next),
      };
    case "offline":
      return stay(next.resumePhase === "playing" ? { ...next, resumePhase: "paused" } : next);
    case "loading":
    case "paused":
    case "recovering":
    case "failed":
      return stay(next);
  }
}

function onProgress(state: RecoveryState, ctx: RecoveryContext, currentTime: number): Step {
  // Checked first: a seek into a bad range moved `position` there already.
  const bad = state.badSegments.find((segment) => atSegment(currentTime, segment, ctx));
  if (bad !== undefined && state.phase !== "offline" && state.phase !== "failed" && !busy(state)) {
    return skipBadSegment(state, ctx, currentTime, bad);
  }
  if (Math.abs(currentTime - state.position) <= PROGRESS_EPSILON_SEC) {
    return stay(state);
  }
  const spot = state.mediaSpot;
  const healthy = spot !== null && currentTime > spot.position + ctx.config.healthyPlaySec;
  const next: RecoveryState = {
    ...state,
    position: currentTime,
    lastProgressAt: ctx.now,
    ...(healthy ? { mediaSpot: null, mediaRecoveries: 0 } : {}),
  };
  if (next.wantsPlay && (next.phase === "loading" || awaitingPlayback(next))) {
    return recovered(next, ctx, "playing");
  }
  return stay(next);
}

function errorKindOf(kind: string, expired: boolean): ErrorKind {
  if (expired) {
    return "expiredLink";
  }
  return kind === "manifest" ? "manifest" : "network";
}

function onNetworkError(
  state: RecoveryState,
  ctx: RecoveryContext,
  event: Extract<RecoveryEvent, { type: "networkError" }>,
): Step {
  const { config } = ctx;
  const expired =
    event.httpStatus !== undefined && config.expiredStatuses.includes(event.httpStatus);
  if (state.phase === "failed" || (!event.fatal && !expired)) {
    return stay(state);
  }
  if (state.phase === "offline") {
    return stay({ ...state, needsReload: true });
  }
  if (busy(state)) {
    return stay(state);
  }
  const details: ErrorDetails = {
    position: state.position,
    httpStatus: event.httpStatus,
    host: event.host,
    segment: event.segment,
    detail: event.detail,
  };
  if (expired && state.linkRefreshes < config.maxLinkRefreshes) {
    return {
      state: {
        ...state,
        phase: "recovering",
        pending: { kind: "links" },
        linkRefreshes: state.linkRefreshes + 1,
        errorShown: true,
      },
      actions: [{ type: "refreshLinks" }, showError("expiredLink", false, "refreshLinks", details)],
    };
  }
  return retryOrFail(state, ctx, errorKindOf(event.kind, expired), details, "reloadSource");
}

function skipTarget(
  position: number,
  segment: SegmentRef | undefined,
  state: RecoveryState,
  ctx: RecoveryContext,
): number {
  const { config } = ctx;
  const end =
    segment === undefined ? position + config.skipFallbackSec : segment.start + segment.duration;
  const target = Math.max(end, position + config.minSkipSec);
  return state.duration === null ? target : Math.min(target, state.duration);
}

function sameSegment(a: SegmentRef, b: SegmentRef): boolean {
  return a.contentType === b.contentType && Math.abs(a.start - b.start) <= SEGMENT_EPSILON_SEC;
}

/** True when `position` is inside the segment or just before its start. */
function atSegment(position: number, segment: SegmentRef, ctx: RecoveryContext): boolean {
  return (
    position >= segment.start - ctx.config.badSegmentLeadSec &&
    position < segment.start + segment.duration
  );
}

/** Playback reached a bad range: jump to its end (ADR 005, 9.8). */
function skipBadSegment(
  state: RecoveryState,
  ctx: RecoveryContext,
  position: number,
  segment: SegmentRef,
): Step {
  const target = skipTarget(position, segment, state, ctx);
  const toast = showError("media", false, "skipSegment", {
    position: segment.start,
    segment,
    skipTo: target,
  });
  if (state.phase === "playing" || state.phase === "paused") {
    // The engine still streams: a seek keeps the phase and the buffer after the range.
    return {
      state: { ...state, position: target, lastProgressAt: ctx.now, errorShown: true },
      actions: [{ type: "skipTo", position: target, seek: true }, toast],
    };
  }
  return {
    state: {
      ...state,
      phase: "recovering",
      pending: { kind: "media" },
      position: target,
      lastProgressAt: ctx.now,
      errorShown: true,
    },
    actions: [{ type: "skipTo", position: target }, toast],
  };
}

/**
 * A fatal append error of a known segment (ADR 005, 9.8).
 * Retry it with a reload; when it fails again, mark it bad.
 * A bad range at the play position is skipped at once; one ahead is dropped and skipped later.
 */
function onSegmentError(
  state: RecoveryState,
  ctx: RecoveryContext,
  event: Extract<RecoveryEvent, { type: "mediaError" }>,
  segment: SegmentRef,
): Step {
  const { config } = ctx;
  const spot = state.mediaSpot;
  const same = spot?.segment !== undefined && sameSegment(spot.segment, segment);
  const count = same ? spot.count + 1 : 1;
  const details: ErrorDetails = { position: segment.start, segment, detail: event.detail };
  const base: RecoveryState = {
    ...state,
    phase: "recovering",
    pending: { kind: "source" },
    position: event.position,
    lastProgressAt: ctx.now,
    mediaRecoveries: state.mediaRecoveries + 1,
    mediaSpot: { position: same ? spot.position : event.position, count, segment },
    errorShown: true,
  };
  if (count <= config.segmentRetries) {
    return {
      state: base,
      actions: [reload(base), showError("media", false, "recoverMedia", details)],
    };
  }
  const known = state.badSegments.some((bad) => sameSegment(bad, segment));
  const marked: RecoveryState = {
    ...base,
    badSegments: known ? state.badSegments : [...state.badSegments, segment],
  };
  const drop: RecoveryAction = { type: "dropSegment", segment };
  if (atSegment(event.position, segment, ctx)) {
    const target = skipTarget(event.position, segment, state, ctx);
    return {
      state: { ...marked, pending: { kind: "media" }, position: target, mediaSpot: null },
      actions: [
        drop,
        { type: "skipTo", position: target },
        showError("media", false, "skipSegment", { ...details, skipTo: target }),
      ],
    };
  }
  return {
    state: marked,
    actions: [drop, reload(marked), showError("media", false, "reloadSource", details)],
  };
}

function mediaStepAt(steps: readonly MediaStep[], count: number): MediaStep {
  return steps[Math.min(count, steps.length) - 1] ?? "skip";
}

function onMediaError(
  state: RecoveryState,
  ctx: RecoveryContext,
  event: Extract<RecoveryEvent, { type: "mediaError" }>,
): Step {
  const { config } = ctx;
  if (state.phase === "failed" || !event.fatal) {
    return stay(state);
  }
  if (state.phase === "offline") {
    return stay({ ...state, needsReload: true });
  }
  if (busy(state)) {
    return stay(state);
  }
  const details: ErrorDetails = {
    position: event.position,
    segment: event.segment,
    detail: event.detail,
  };
  if (state.mediaRecoveries >= config.maxMediaRecoveries) {
    return fail({ ...state, position: event.position }, "media", {
      ...details,
      attempt: state.mediaRecoveries,
      maxAttempts: config.maxMediaRecoveries,
    });
  }
  if (event.segment?.contentType !== undefined) {
    return onSegmentError(state, ctx, event, event.segment);
  }
  const spot = state.mediaSpot;
  const same =
    spot !== null && Math.abs(event.position - spot.position) <= config.sameSpotToleranceSec;
  const count = same ? spot.count + 1 : 1;
  const base: RecoveryState = {
    ...state,
    phase: "recovering",
    pending: { kind: "media" },
    position: event.position,
    lastProgressAt: ctx.now,
    mediaRecoveries: state.mediaRecoveries + 1,
    mediaSpot: { position: same ? spot.position : event.position, count },
    errorShown: true,
  };
  const step = mediaStepAt(config.mediaSteps, count);
  switch (step) {
    case "recoverMediaError":
    case "swapAudioCodec":
      return {
        state: base,
        actions: [{ type: step }, showError("media", false, "recoverMedia", details)],
      };
    case "reloadSource":
      return {
        state: { ...base, pending: { kind: "source" } },
        actions: [reload(base), showError("media", false, "reloadSource", details)],
      };
    case "skip": {
      const target = skipTarget(event.position, event.segment, state, ctx);
      return {
        state: { ...base, position: target, mediaSpot: null },
        actions: [
          { type: "skipTo", position: target },
          showError("media", false, "skipSegment", { ...details, skipTo: target }),
        ],
      };
    }
  }
}

function onStallTick(state: RecoveryState, ctx: RecoveryContext): Step {
  const { config } = ctx;
  if (!watchdogActive(state) || ctx.now - state.lastProgressAt < config.stallTimeoutMs) {
    return stay(state);
  }
  const attempt = state.attempt + 1;
  if (attempt > config.maxAttempts) {
    return fail(state, "stall", {
      position: state.position,
      attempt: state.attempt,
      maxAttempts: config.maxAttempts,
    });
  }
  return {
    state: {
      ...state,
      phase: "stalled",
      pending: { kind: "source" },
      attempt,
      lastProgressAt: ctx.now,
      errorShown: true,
    },
    actions: [
      reload(state),
      showError("stall", false, "reloadSource", {
        position: state.position,
        attempt,
        maxAttempts: config.maxAttempts,
      }),
    ],
  };
}

function onOffline(state: RecoveryState): Step {
  if (state.phase === "offline" || state.phase === "failed") {
    return stay(state);
  }
  const broken = state.pending !== null || state.phase === "stalled";
  return {
    state: {
      ...state,
      phase: "offline",
      pending: null,
      resumePhase: broken ? "loading" : state.phase,
      needsReload: broken,
      errorShown: true,
    },
    actions: [showError("offline", false, "waitForNetwork", { position: state.position })],
  };
}

/** Fresh start at the kept position: all counters reset, source reloaded. */
function restart(state: RecoveryState, ctx: RecoveryContext): Step {
  const next: RecoveryState = {
    ...state,
    phase: "recovering",
    pending: { kind: "source" },
    attempt: 0,
    linkRefreshes: 0,
    mediaRecoveries: 0,
    mediaSpot: null,
    needsReload: false,
    lastProgressAt: ctx.now,
    errorShown: false,
  };
  return { state: next, actions: [...clearErrorActions(state), reload(state)] };
}

function onOnline(state: RecoveryState, ctx: RecoveryContext): Step {
  if (state.phase === "failed" || (state.phase === "offline" && state.needsReload)) {
    return restart(state, ctx);
  }
  if (state.phase !== "offline") {
    return stay(state);
  }
  return {
    state: { ...state, phase: state.resumePhase, lastProgressAt: ctx.now, errorShown: false },
    actions: clearErrorActions(state),
  };
}

function onRetryTimer(state: RecoveryState, ctx: RecoveryContext, timerId: number): Step {
  const pending = state.pending;
  if (state.phase !== "recovering" || pending?.kind !== "timer" || pending.timerId !== timerId) {
    return stay(state);
  }
  if (pending.then === "refreshLinks") {
    return { state: { ...state, pending: { kind: "links" } }, actions: [{ type: "refreshLinks" }] };
  }
  return {
    state: { ...state, pending: { kind: "source" }, lastProgressAt: ctx.now },
    actions: [reload(state)],
  };
}

function awaitingLinks(state: RecoveryState): boolean {
  return state.phase === "recovering" && state.pending?.kind === "links";
}

function onLinksRefreshed(state: RecoveryState, ctx: RecoveryContext): Step {
  if (!awaitingLinks(state)) {
    return stay(state);
  }
  return {
    state: { ...state, pending: { kind: "source" }, lastProgressAt: ctx.now },
    actions: [reload(state)],
  };
}

function onLinksRefreshFailed(
  state: RecoveryState,
  ctx: RecoveryContext,
  reason: string | undefined,
): Step {
  if (!awaitingLinks(state)) {
    return stay(state);
  }
  return retryOrFail(
    { ...state, pending: null },
    ctx,
    "expiredLink",
    { position: state.position, detail: reason },
    "refreshLinks",
  );
}

function onUserRetry(state: RecoveryState, ctx: RecoveryContext): Step {
  if (state.phase === "offline") {
    return stay({ ...state, needsReload: true });
  }
  return restart(state, ctx);
}

function handle(state: RecoveryState, event: RecoveryEvent, ctx: RecoveryContext): Step {
  switch (event.type) {
    case "loaded":
      return onLoaded(state, event.duration);
    case "playing":
      return onPlaying(state, ctx);
    case "play":
      return onPlay(state, ctx);
    case "pause":
      return onPause(state);
    case "progress":
      return onProgress(state, ctx, event.currentTime);
    case "seek":
      // Only the kept position moves: a seek is not playback (ADR 005, 13.4).
      return stay({ ...state, position: event.position });
    case "networkError":
      return onNetworkError(state, ctx, event);
    case "mediaError":
      return onMediaError(state, ctx, event);
    case "stallTick":
      return onStallTick(state, ctx);
    case "offline":
      return onOffline(state);
    case "online":
      return onOnline(state, ctx);
    case "retryTimerFired":
      return onRetryTimer(state, ctx, event.timerId);
    case "linksRefreshed":
      return onLinksRefreshed(state, ctx);
    case "linksRefreshFailed":
      return onLinksRefreshFailed(state, ctx, event.reason);
    case "userRetry":
      return onUserRetry(state, ctx);
  }
}

function logLevel(event: RecoveryEvent, to: Phase): LogLevel {
  if (to === "failed") {
    return "error";
  }
  switch (event.type) {
    case "networkError":
    case "mediaError":
    case "offline":
    case "linksRefreshFailed":
      return "warn";
    case "loaded":
    case "playing":
    case "play":
    case "pause":
    case "progress":
    case "seek":
    case "stallTick":
    case "online":
    case "retryTimerFired":
    case "linksRefreshed":
    case "userRetry":
      return to === "stalled" ? "warn" : "info";
  }
}

/**
 * One step of the machine.
 * Returns the next state and the commands to run, in order.
 * A `log` action comes first, except for `progress`, `seek` and `stallTick` events that change nothing visible.
 */
export function transition(
  state: RecoveryState,
  event: RecoveryEvent,
  ctx: RecoveryContext,
): TransitionResult {
  const result = handle(state, event, ctx);
  const from = state.phase;
  const to = result.state.phase;
  const quiet = event.type === "progress" || event.type === "seek" || event.type === "stallTick";
  if (quiet && from === to && result.actions.length === 0) {
    return result;
  }
  const log: RecoveryAction = {
    type: "log",
    level: logLevel(event, to),
    message: formatLogLine(event, from, to),
    from,
    to,
  };
  return { state: result.state, actions: [log, ...result.actions] };
}
