import { describe, expect, it } from "vitest";

import { createConfig } from "./config";
import { createInitialState, transition } from "./machine";
import type {
  Phase,
  RecoveryAction,
  RecoveryConfig,
  RecoveryContext,
  RecoveryEvent,
  RecoveryState,
} from "./types";

const CONFIG = createConfig({ jitter: 0 });

function ctxAt(now: number, config: RecoveryConfig = CONFIG): RecoveryContext {
  return { now, random: () => 0.5, config };
}

/** Runs events at the given times; returns the last state and all actions. */
function run(
  state: RecoveryState,
  steps: readonly (RecoveryEvent | [RecoveryEvent, number])[],
  config: RecoveryConfig = CONFIG,
): { state: RecoveryState; actions: RecoveryAction[] } {
  let current = state;
  const actions: RecoveryAction[] = [];
  for (const step of steps) {
    const [event, now] = Array.isArray(step) ? step : [step, current.lastProgressAt];
    const result = transition(current, event, ctxAt(now, config));
    current = result.state;
    actions.push(...result.actions);
  }
  return { state: current, actions };
}

/** Actions without log lines. */
function commands(actions: readonly RecoveryAction[]): RecoveryAction[] {
  return actions.filter((a) => a.type !== "log");
}

function types(actions: readonly RecoveryAction[]): string[] {
  return commands(actions).map((a) => a.type);
}

function only<T extends RecoveryAction["type"]>(
  actions: readonly RecoveryAction[],
  type: T,
): Extract<RecoveryAction, { type: T }> {
  const found = actions.filter((a): a is Extract<RecoveryAction, { type: T }> => a.type === type);
  expect(found).toHaveLength(1);
  return found[0] as Extract<RecoveryAction, { type: T }>;
}

/** A machine that plays at `position`, with no error shown. */
function playingAt(position = 100, now = 0): RecoveryState {
  return run(createInitialState({ position, autoplay: true, now }), [
    [{ type: "loaded", duration: 1000 }, now],
    [{ type: "playing" }, now],
  ]).state;
}

/** A machine that is paused at `position`. */
function pausedAt(position = 100): RecoveryState {
  return run(playingAt(position), [{ type: "pause" }]).state;
}

const segFail: RecoveryEvent = { type: "networkError", kind: "segment", fatal: true };
const expired: RecoveryEvent = {
  type: "networkError",
  kind: "segment",
  fatal: true,
  httpStatus: 403,
  host: "vd1.okcdn.ru",
};
const decode = (position: number): RecoveryEvent => ({ type: "mediaError", fatal: true, position });

/** State in each phase, for table tests. */
function inPhase(phase: Phase): RecoveryState {
  switch (phase) {
    case "loading":
      return createInitialState({ position: 100, autoplay: true });
    case "playing":
      return playingAt();
    case "paused":
      return pausedAt();
    case "stalled":
      return run(playingAt(), [[{ type: "stallTick" }, 20_000]]).state;
    case "recovering":
      return run(playingAt(), [segFail]).state;
    case "offline":
      return run(playingAt(), [{ type: "offline" }]).state;
    case "failed":
      return run(playingAt(), [segFail], createConfig({ maxAttempts: 0 })).state;
  }
}

const ALL_PHASES: Phase[] = [
  "loading",
  "playing",
  "paused",
  "stalled",
  "recovering",
  "offline",
  "failed",
];

describe("createInitialState", () => {
  it("starts loading with defaults", () => {
    const state = createInitialState();
    expect(state).toMatchObject({
      phase: "loading",
      pending: null,
      position: 0,
      wantsPlay: false,
      lastProgressAt: 0,
      attempt: 0,
      errorShown: false,
    });
  });

  it("keeps the resume position and autoplay", () => {
    const state = createInitialState({ position: 42, autoplay: true, now: 5 });
    expect(state).toMatchObject({ position: 42, wantsPlay: true, lastProgressAt: 5 });
  });

  it.each(ALL_PHASES)("table helper builds phase %s", (phase) => {
    expect(inPhase(phase).phase).toBe(phase);
  });
});

describe("loading and playback", () => {
  it("loaded with autoplay keeps loading until playing", () => {
    const { state } = run(createInitialState({ autoplay: true }), [
      { type: "loaded", duration: 600 },
    ]);
    expect(state.phase).toBe("loading");
    expect(state.duration).toBe(600);
  });

  it("loaded without autoplay goes to paused", () => {
    const { state } = run(createInitialState(), [{ type: "loaded" }]);
    expect(state.phase).toBe("paused");
    expect(state.duration).toBeNull();
  });

  it("loaded keeps a known duration when the event has none", () => {
    const { state } = run(playingAt(), [{ type: "loaded" }]);
    expect(state.duration).toBe(1000);
    expect(state.phase).toBe("playing");
  });

  it("loaded in a paused machine changes nothing but the duration", () => {
    const { state } = run(pausedAt(), [{ type: "loaded", duration: 5 }]);
    expect(state.phase).toBe("paused");
    expect(state.duration).toBe(5);
  });

  it("playing goes to playing", () => {
    expect(playingAt().phase).toBe("playing");
  });

  it("play sets the intent and restarts the watchdog clock", () => {
    const { state, actions } = run(pausedAt(), [[{ type: "play" }, 500]]);
    expect(state).toMatchObject({ phase: "paused", wantsPlay: true, lastProgressAt: 500 });
    expect(types(actions)).toEqual([]);
  });

  it("pause from playing goes to paused", () => {
    const state = pausedAt();
    expect(state).toMatchObject({ phase: "paused", wantsPlay: false });
  });

  it.each<Phase>(["loading", "paused", "recovering", "failed"])(
    "pause in %s only drops the play intent",
    (phase) => {
      const before = inPhase(phase);
      const { state, actions } = run(before, [{ type: "pause" }]);
      expect(state.phase).toBe(phase);
      expect(state.wantsPlay).toBe(false);
      expect(types(actions)).toEqual([]);
    },
  );

  it("pause while stalled goes to paused and hides the error", () => {
    const { state, actions } = run(inPhase("stalled"), [{ type: "pause" }]);
    expect(state).toMatchObject({ phase: "paused", pending: null, errorShown: false });
    expect(types(actions)).toEqual(["clearError"]);
  });

  it("progress updates the position and the watchdog clock", () => {
    const { state, actions } = run(playingAt(100), [[{ type: "progress", currentTime: 101 }, 250]]);
    expect(state).toMatchObject({ position: 101, lastProgressAt: 250 });
    expect(actions).toEqual([]);
  });

  it("progress without a change is ignored", () => {
    const before = playingAt(100);
    const { state, actions } = run(before, [[{ type: "progress", currentTime: 100.0005 }, 9]]);
    expect(state).toBe(before);
    expect(actions).toEqual([]);
  });

  it("progress while loading with autoplay counts as playing", () => {
    const { state } = run(createInitialState({ autoplay: true }), [
      [{ type: "progress", currentTime: 1 }, 10],
    ]);
    expect(state.phase).toBe("playing");
  });

  it.each(["playing", "paused", "recovering", "stalled", "offline", "failed"] as const)(
    "seek in %s only moves the kept position",
    (phase) => {
      const before = inPhase(phase);
      const { state, actions } = run(before, [[{ type: "seek", position: 1434 }, 99]]);
      expect(state).toEqual({ ...before, position: 1434 });
      expect(actions).toEqual([]);
    },
  );

  it("progress while paused (a seek) only moves the position", () => {
    const { state } = run(pausedAt(100), [{ type: "progress", currentTime: 300 }]);
    expect(state).toMatchObject({ phase: "paused", position: 300 });
  });
});

describe("network errors and backoff", () => {
  it("a fatal segment error schedules a retry and shows a toast", () => {
    const { state, actions } = run(playingAt(100), [
      { ...segFail, httpStatus: 503, host: "vd1.okcdn.ru", detail: "fragLoadError" },
    ]);
    expect(state).toMatchObject({
      phase: "recovering",
      pending: { kind: "timer", timerId: 1, then: "reloadSource" },
      attempt: 1,
      errorShown: true,
    });
    expect(types(actions)).toEqual(["scheduleRetry", "showError"]);
    expect(only(actions, "scheduleRetry")).toEqual({
      type: "scheduleRetry",
      timerId: 1,
      delayMs: 1000,
      attempt: 1,
      maxAttempts: 10,
    });
    expect(only(actions, "showError")).toMatchObject({
      kind: "network",
      fatal: false,
      nextStep: "retry",
      summary: "Network lost, retrying in 1 s (attempt 1 of 10)",
      details: { position: 100, httpStatus: 503, host: "vd1.okcdn.ru", detail: "fragLoadError" },
    });
  });

  it("a manifest error is reported as manifest", () => {
    const { actions } = run(playingAt(), [{ type: "networkError", kind: "manifest", fatal: true }]);
    expect(only(actions, "showError").kind).toBe("manifest");
  });

  it("the timer reloads the source at the same position with autoplay", () => {
    const { state, actions } = run(playingAt(100), [
      segFail,
      [{ type: "retryTimerFired", timerId: 1 }, 1000],
    ]);
    expect(state).toMatchObject({
      phase: "recovering",
      pending: { kind: "source" },
      lastProgressAt: 1000,
    });
    expect(commands(actions).at(-1)).toEqual({
      type: "reloadSource",
      position: 100,
      autoplay: true,
    });
  });

  it("keeps the paused state through a reload", () => {
    const { actions } = run(pausedAt(50), [segFail, { type: "retryTimerFired", timerId: 1 }]);
    expect(only(actions, "reloadSource")).toEqual({
      type: "reloadSource",
      position: 50,
      autoplay: false,
    });
  });

  it("delays grow exponentially and links are refreshed at attempt 3", () => {
    const { actions, state } = run(playingAt(100), [
      segFail,
      { type: "retryTimerFired", timerId: 1 },
      segFail,
      { type: "retryTimerFired", timerId: 2 },
      segFail,
    ]);
    const delays = commands(actions)
      .filter((a) => a.type === "scheduleRetry")
      .map((a) => a.delayMs);
    expect(delays).toEqual([1000, 2000, 4000]);
    expect(state.pending).toEqual({ kind: "timer", timerId: 3, then: "refreshLinks" });
    expect(commands(actions).at(-1)).toMatchObject({
      nextStep: "refreshLinks",
      summary: "Network lost, getting fresh video links in 4 s (attempt 3 of 10)",
    });
  });

  it("a timer for links issues refreshLinks", () => {
    const config = createConfig({ jitter: 0, refreshLinksAtAttempt: 1 });
    const { state, actions } = run(
      playingAt(),
      [segFail, { type: "retryTimerFired", timerId: 1 }],
      config,
    );
    expect(state.pending).toEqual({ kind: "links" });
    expect(types(actions).at(-1)).toBe("refreshLinks");
  });

  it("gives up after max attempts with a fatal overlay", () => {
    const config = createConfig({ jitter: 0, maxAttempts: 2, refreshLinksAtAttempt: 99 });
    const { state, actions } = run(
      playingAt(100),
      [
        segFail,
        { type: "retryTimerFired", timerId: 1 },
        segFail,
        { type: "retryTimerFired", timerId: 2 },
        segFail,
      ],
      config,
    );
    expect(state).toMatchObject({ phase: "failed", pending: null, position: 100 });
    const last = commands(actions).at(-1);
    expect(last).toMatchObject({
      type: "showError",
      fatal: true,
      nextStep: "giveUp",
      summary: "Network lost: could not load the video after 2 attempts. Press Retry to try again.",
    });
    expect(actions.at(-2)).toMatchObject({ type: "log", level: "error", to: "failed" });
  });

  it("success resets attempts and hides the error", () => {
    const { state, actions } = run(playingAt(100), [
      segFail,
      { type: "retryTimerFired", timerId: 1 },
      [{ type: "playing" }, 3000],
    ]);
    expect(state).toMatchObject({ phase: "playing", attempt: 0, pending: null, errorShown: false });
    expect(types(actions).at(-1)).toBe("clearError");
  });

  it("progress after a reload counts as recovered", () => {
    const { state } = run(playingAt(100), [
      segFail,
      { type: "retryTimerFired", timerId: 1 },
      { type: "progress", currentTime: 100.5 },
    ]);
    expect(state).toMatchObject({ phase: "playing", attempt: 0 });
  });

  it("progress while a timer runs does not end the recovery", () => {
    const { state } = run(playingAt(100), [segFail, { type: "progress", currentTime: 101 }]);
    expect(state).toMatchObject({ phase: "recovering", position: 101 });
  });

  it("the reload uses the newest position after a seek", () => {
    const { actions } = run(playingAt(100), [
      segFail,
      { type: "progress", currentTime: 400 },
      { type: "retryTimerFired", timerId: 1 },
    ]);
    expect(only(actions, "reloadSource").position).toBe(400);
  });

  it("playing while a timer runs keeps the timer", () => {
    const { state } = run(playingAt(), [segFail, { type: "playing" }]);
    expect(state.pending).toMatchObject({ kind: "timer" });
  });

  it("ignores non-fatal network errors", () => {
    const before = playingAt();
    const { state, actions } = run(before, [{ ...segFail, fatal: false, httpStatus: 500 }]);
    expect(state).toEqual(before);
    expect(types(actions)).toEqual([]);
    expect(actions[0]).toMatchObject({ type: "log", level: "warn" });
  });

  it("ignores more errors while a timer runs", () => {
    const first = run(playingAt(), [segFail]).state;
    const { state, actions } = run(first, [segFail]);
    expect(state).toEqual(first);
    expect(types(actions)).toEqual([]);
  });

  it("ignores stale and unknown timers", () => {
    const recovering = run(playingAt(), [segFail]).state;
    for (const state of [recovering, playingAt()]) {
      const result = run(state, [{ type: "retryTimerFired", timerId: 99 }]);
      expect(result.state).toEqual(state);
      expect(types(result.actions)).toEqual([]);
    }
  });

  it("a failure after a reload counts the next attempt", () => {
    const { state } = run(playingAt(), [segFail, { type: "retryTimerFired", timerId: 1 }, segFail]);
    expect(state).toMatchObject({ attempt: 2, pending: { kind: "timer", timerId: 2 } });
  });
});

describe("expired links (HTTP 403 and 410)", () => {
  it.each([403, 410])("HTTP %i refreshes links", (httpStatus) => {
    const { state, actions } = run(playingAt(100), [{ ...expired, httpStatus }]);
    expect(state).toMatchObject({
      phase: "recovering",
      pending: { kind: "links" },
      linkRefreshes: 1,
    });
    expect(types(actions)).toEqual(["refreshLinks", "showError"]);
    expect(only(actions, "showError")).toMatchObject({
      kind: "expiredLink",
      nextStep: "refreshLinks",
      summary: "Video link expired, getting fresh video links",
      details: { httpStatus, host: "vd1.okcdn.ru", position: 100 },
    });
  });

  it("a non-fatal 403 still refreshes links", () => {
    const { state } = run(playingAt(), [{ ...expired, fatal: false }]);
    expect(state.pending).toEqual({ kind: "links" });
  });

  it("fresh links reload at the same position", () => {
    const { state, actions } = run(playingAt(100), [expired, [{ type: "linksRefreshed" }, 700]]);
    expect(state).toMatchObject({ pending: { kind: "source" }, lastProgressAt: 700 });
    expect(commands(actions).at(-1)).toEqual({
      type: "reloadSource",
      position: 100,
      autoplay: true,
    });
  });

  it("a failed refresh backs off and refreshes again", () => {
    const { state, actions } = run(playingAt(), [
      expired,
      { type: "linksRefreshFailed", reason: "HTTP 500" },
      { type: "retryTimerFired", timerId: 1 },
    ]);
    expect(state.pending).toEqual({ kind: "links" });
    const shown = commands(actions).filter((a) => a.type === "showError");
    expect(shown.at(-1)).toMatchObject({
      kind: "expiredLink",
      nextStep: "refreshLinks",
      summary: "Video link expired, getting fresh video links in 1 s (attempt 1 of 10)",
      details: { detail: "HTTP 500", attempt: 1 },
    });
    expect(types(actions).at(-1)).toBe("refreshLinks");
  });

  it("after max link refreshes a 403 is a plain retry", () => {
    const { state, actions } = run(playingAt(), [
      expired,
      { type: "linksRefreshed" },
      expired,
      { type: "linksRefreshed" },
      expired,
    ]);
    expect(state).toMatchObject({ pending: { kind: "timer" }, attempt: 1, linkRefreshes: 2 });
    expect(commands(actions).at(-1)).toMatchObject({ kind: "expiredLink", nextStep: "retry" });
  });

  it("ignores 403 while links are refreshing", () => {
    const refreshing = run(playingAt(), [expired]).state;
    expect(run(refreshing, [expired]).state).toEqual(refreshing);
  });

  it.each<RecoveryEvent>([{ type: "linksRefreshed" }, { type: "linksRefreshFailed" }])(
    "ignores stale %o",
    (event) => {
      const before = playingAt();
      const { state, actions } = run(before, [event]);
      expect(state).toEqual(before);
      expect(types(actions)).toEqual([]);
    },
  );

  it("playback resets the link refresh count", () => {
    const { state } = run(playingAt(), [expired, { type: "linksRefreshed" }, { type: "playing" }]);
    expect(state.linkRefreshes).toBe(0);
  });
});

describe("stall watchdog", () => {
  it("does nothing before the timeout", () => {
    const before = playingAt(100, 0);
    const { state, actions } = run(before, [[{ type: "stallTick" }, 11_999]]);
    expect(state).toBe(before);
    expect(actions).toEqual([]);
  });

  it("reloads at the same position after the timeout", () => {
    const { state, actions } = run(playingAt(100, 0), [[{ type: "stallTick" }, 12_000]]);
    expect(state).toMatchObject({
      phase: "stalled",
      pending: { kind: "source" },
      attempt: 1,
      lastProgressAt: 12_000,
    });
    expect(types(actions)).toEqual(["reloadSource", "showError"]);
    expect(only(actions, "reloadSource")).toEqual({
      type: "reloadSource",
      position: 100,
      autoplay: true,
    });
    expect(only(actions, "showError")).toMatchObject({
      kind: "stall",
      summary: "Playback stalled at 1:40, reloading the stream (attempt 1 of 10)",
    });
    expect(actions[0]).toMatchObject({
      type: "log",
      level: "warn",
      from: "playing",
      to: "stalled",
    });
  });

  it("progress resets the clock", () => {
    const { state } = run(playingAt(100, 0), [
      [{ type: "progress", currentTime: 101 }, 10_000],
      [{ type: "stallTick" }, 20_000],
    ]);
    expect(state.phase).toBe("playing");
  });

  it("progress after a stall reload recovers", () => {
    const { state, actions } = run(inPhase("stalled"), [{ type: "progress", currentTime: 101 }]);
    expect(state).toMatchObject({ phase: "playing", attempt: 0 });
    expect(types(actions)).toEqual(["clearError"]);
  });

  it("a stall that repeats reloads again and is logged", () => {
    const { state, actions } = run(inPhase("stalled"), [[{ type: "stallTick" }, 40_000]]);
    expect(state).toMatchObject({ phase: "stalled", attempt: 2 });
    expect(actions[0]).toMatchObject({ type: "log", from: "stalled", to: "stalled" });
    expect(types(actions)).toEqual(["reloadSource", "showError"]);
  });

  it("gives up after max attempts", () => {
    const config = createConfig({ maxAttempts: 1 });
    const { state, actions } = run(
      playingAt(100, 0),
      [
        [{ type: "stallTick" }, 12_000],
        [{ type: "stallTick" }, 24_000],
      ],
      config,
    );
    expect(state.phase).toBe("failed");
    expect(commands(actions).at(-1)).toMatchObject({
      kind: "stall",
      fatal: true,
      summary: "Playback is stuck at 1:40 after 1 attempts. Press Retry to try again.",
    });
  });

  it.each<[string, RecoveryState, boolean]>([
    ["loading with autoplay", inPhase("loading"), true],
    ["loading without autoplay", createInitialState(), false],
    ["playing", inPhase("playing"), true],
    ["paused", inPhase("paused"), false],
    ["paused after play", run(inPhase("paused"), [[{ type: "play" }, 0]]).state, true],
    ["recovering with a timer", inPhase("recovering"), false],
    [
      "recovering after a reload",
      run(inPhase("recovering"), [{ type: "retryTimerFired", timerId: 1 }]).state,
      true,
    ],
    ["recovering with links", run(playingAt(), [expired]).state, false],
    ["recovering after a media step", run(playingAt(), [decode(5)]).state, true],
    ["offline", inPhase("offline"), false],
    ["failed", inPhase("failed"), false],
  ])("watchdog in %s: %s", (_name, before, fires) => {
    const { actions } = run(before, [[{ type: "stallTick" }, before.lastProgressAt + 60_000]]);
    expect(types(actions).includes("reloadSource")).toBe(fires);
  });
});

describe("media errors", () => {
  it("the first decode error calls recoverMediaError", () => {
    const { state, actions } = run(playingAt(100), [
      { type: "mediaError", fatal: true, position: 100, detail: "bufferAppendError" },
    ]);
    expect(state).toMatchObject({
      phase: "recovering",
      pending: { kind: "media" },
      mediaSpot: { position: 100, count: 1 },
      mediaRecoveries: 1,
    });
    expect(types(actions)).toEqual(["recoverMediaError", "showError"]);
    expect(only(actions, "showError")).toMatchObject({
      kind: "media",
      nextStep: "recoverMedia",
      summary: "Video decode error at 1:40, recovering",
      details: { detail: "bufferAppendError" },
    });
  });

  it("the ladder at one spot: recover, reload, skip to the next segment", () => {
    const segment = { index: 17, start: 96, duration: 6 };
    const err: RecoveryEvent = { type: "mediaError", fatal: true, position: 100, segment };
    const { state, actions } = run(playingAt(100), [err, { ...err, position: 100.4 }, err]);
    expect(types(actions)).toEqual([
      "recoverMediaError",
      "showError",
      "reloadSource",
      "showError",
      "skipTo",
      "showError",
    ]);
    expect(only(actions, "reloadSource")).toEqual({
      type: "reloadSource",
      position: 100.4,
      autoplay: true,
    });
    expect(only(actions, "skipTo")).toEqual({ type: "skipTo", position: 102 });
    expect(commands(actions).at(-1)).toMatchObject({
      nextStep: "skipSegment",
      summary: "Skipped a broken part of the video: 1:40 to 1:42",
      details: { skipTo: 102, segment },
    });
    expect(state).toMatchObject({ position: 102, mediaSpot: null, mediaRecoveries: 3 });
  });

  it("errors at another spot start the ladder again", () => {
    const { state, actions } = run(playingAt(100), [decode(100), decode(105)]);
    expect(types(actions)).toEqual([
      "recoverMediaError",
      "showError",
      "recoverMediaError",
      "showError",
    ]);
    expect(state.mediaSpot).toEqual({ position: 105, count: 1 });
  });

  it("the last ladder step repeats", () => {
    const config = createConfig({ mediaSteps: ["recoverMediaError"] });
    const { actions } = run(playingAt(100), [decode(100), decode(100)], config);
    expect(types(actions)).toEqual([
      "recoverMediaError",
      "showError",
      "recoverMediaError",
      "showError",
    ]);
  });

  it("swapAudioCodec is a ladder step", () => {
    const config = createConfig({ mediaSteps: ["swapAudioCodec"] });
    const { actions } = run(playingAt(100), [decode(100)], config);
    expect(types(actions)).toEqual(["swapAudioCodec", "showError"]);
  });

  it("an empty ladder skips", () => {
    const config = createConfig({ mediaSteps: [] });
    const { actions } = run(playingAt(100), [decode(100)], config);
    expect(only(actions, "skipTo").position).toBe(106);
  });

  it.each<
    [
      string,
      number,
      { index: number; start: number; duration: number } | undefined,
      number | null,
      number,
    ]
  >([
    ["unknown segment: fallback length", 100, undefined, null, 106],
    ["segment end", 100, { index: 1, start: 96, duration: 6 }, null, 102],
    ["minimum skip at a segment end", 101.9, { index: 1, start: 96, duration: 6 }, null, 102.4],
    ["clamped to the duration", 998, undefined, 1000, 1000],
  ])("skip target: %s", (_name, position, segment, duration, target) => {
    const config = createConfig({ mediaSteps: ["skip"] });
    const start = { ...playingAt(position), duration };
    const { actions } = run(
      start,
      [{ type: "mediaError", fatal: true, position, segment }],
      config,
    );
    expect(only(actions, "skipTo").position).toBeCloseTo(target, 6);
  });

  it("playback after a media step recovers", () => {
    const { state, actions } = run(playingAt(100), [decode(100), { type: "playing" }]);
    expect(state).toMatchObject({ phase: "playing", pending: null, mediaRecoveries: 1 });
    expect(types(actions).at(-1)).toBe("clearError");
  });

  it("healthy playback past the spot resets the media memory", () => {
    const { state } = run(playingAt(100), [
      decode(100),
      { type: "progress", currentTime: 105 },
      { type: "progress", currentTime: 111 },
    ]);
    expect(state).toMatchObject({ mediaSpot: null, mediaRecoveries: 0 });
  });

  it("progress near the spot keeps the media memory", () => {
    const { state } = run(playingAt(100), [decode(100), { type: "progress", currentTime: 105 }]);
    expect(state.mediaSpot).toEqual({ position: 100, count: 1 });
  });

  it("gives up after max media recoveries", () => {
    const config = createConfig({ maxMediaRecoveries: 2 });
    const { state, actions } = run(playingAt(100), [decode(100), decode(200), decode(300)], config);
    expect(state).toMatchObject({ phase: "failed", position: 300 });
    expect(commands(actions).at(-1)).toMatchObject({
      kind: "media",
      fatal: true,
      summary:
        "The video keeps failing to decode at 5:00 after 2 attempts. Press Retry to try again.",
    });
  });

  it("ignores non-fatal media errors", () => {
    const before = playingAt();
    const { state, actions } = run(before, [{ type: "mediaError", fatal: false, position: 1 }]);
    expect(state).toEqual(before);
    expect(types(actions)).toEqual([]);
  });

  it("ignores media errors while a network timer runs", () => {
    const recovering = inPhase("recovering");
    expect(run(recovering, [decode(5)]).state).toEqual(recovering);
  });
});

describe("offline and online", () => {
  it("going offline pauses retries and tells the viewer", () => {
    const { state, actions } = run(playingAt(100), [{ type: "offline" }]);
    expect(state).toMatchObject({
      phase: "offline",
      pending: null,
      resumePhase: "playing",
      needsReload: false,
    });
    expect(only(actions, "showError")).toMatchObject({
      kind: "offline",
      nextStep: "waitForNetwork",
      fatal: false,
    });
  });

  it("online without a failure resumes the old phase without a reload", () => {
    const { state, actions } = run(playingAt(100), [
      { type: "offline" },
      [{ type: "online" }, 900],
    ]);
    expect(state).toMatchObject({ phase: "playing", lastProgressAt: 900, errorShown: false });
    expect(types(actions)).toEqual(["showError", "clearError"]);
  });

  it("a pending timer is dropped and replaced by a reload on online", () => {
    const { state, actions } = run(playingAt(100), [
      segFail,
      { type: "offline" },
      { type: "retryTimerFired", timerId: 1 },
      { type: "online" },
    ]);
    expect(types(actions)).toEqual([
      "scheduleRetry",
      "showError",
      "showError",
      "clearError",
      "reloadSource",
    ]);
    expect(state).toMatchObject({ phase: "recovering", pending: { kind: "source" }, attempt: 0 });
  });

  it("going offline while stalled reloads on online", () => {
    const { state } = run(inPhase("stalled"), [{ type: "offline" }]);
    expect(state).toMatchObject({ needsReload: true, resumePhase: "loading" });
  });

  it.each<RecoveryEvent>([segFail, expired, decode(100)])(
    "an error while offline only marks a reload: %o",
    (event) => {
      const { state, actions } = run(inPhase("offline"), [event]);
      expect(state).toMatchObject({ phase: "offline", needsReload: true });
      expect(types(actions)).toEqual([]);
    },
  );

  it("no stall reload while offline", () => {
    const { actions } = run(inPhase("offline"), [[{ type: "stallTick" }, 1e9]]);
    expect(actions).toEqual([]);
  });

  it("playing and pause while offline update the phase to resume", () => {
    const paused = run(pausedAt(), [{ type: "offline" }, { type: "playing" }]).state;
    expect(paused).toMatchObject({ phase: "offline", resumePhase: "playing", wantsPlay: true });
    const again = run(paused, [{ type: "pause" }]).state;
    expect(again).toMatchObject({ resumePhase: "paused", wantsPlay: false });
    const loading = run(createInitialState(), [{ type: "offline" }, { type: "pause" }]).state;
    expect(loading.resumePhase).toBe("loading");
  });

  it.each<Phase>(["offline", "failed"])("offline in %s changes nothing", (phase) => {
    const before = inPhase(phase);
    const { state, actions } = run(before, [{ type: "offline" }]);
    expect(state).toEqual(before);
    expect(types(actions)).toEqual([]);
  });

  it.each<Phase>(["loading", "playing", "paused", "stalled", "recovering"])(
    "online in %s changes nothing",
    (phase) => {
      const before = inPhase(phase);
      const { state, actions } = run(before, [{ type: "online" }]);
      expect(state).toEqual(before);
      expect(types(actions)).toEqual([]);
    },
  );

  it("online after failing starts again", () => {
    const { state, actions } = run(inPhase("failed"), [{ type: "online" }]);
    expect(state).toMatchObject({ phase: "recovering", pending: { kind: "source" }, attempt: 0 });
    expect(types(actions)).toEqual(["clearError", "reloadSource"]);
  });
});

describe("failed and user retry", () => {
  it.each<RecoveryEvent>([
    segFail,
    expired,
    decode(1),
    { type: "stallTick" },
    { type: "linksRefreshed" },
    { type: "linksRefreshFailed" },
    { type: "retryTimerFired", timerId: 1 },
    { type: "loaded" },
  ])("failed ignores %o", (event) => {
    const before = inPhase("failed");
    const { state, actions } = run(before, [[event, 1e9]]);
    expect(state.phase).toBe("failed");
    expect(types(actions)).toEqual([]);
  });

  it("playing after failing means the engine recovered by itself", () => {
    const { state, actions } = run(inPhase("failed"), [{ type: "playing" }]);
    expect(state.phase).toBe("playing");
    expect(types(actions)).toEqual(["clearError"]);
  });

  it("Retry resets every counter and reloads at the kept position", () => {
    const failed = {
      ...inPhase("failed"),
      mediaRecoveries: 4,
      mediaSpot: { position: 1, count: 2 },
    };
    const { state, actions } = run(failed, [{ type: "userRetry" }]);
    expect(state).toMatchObject({
      phase: "recovering",
      pending: { kind: "source" },
      attempt: 0,
      linkRefreshes: 0,
      mediaRecoveries: 0,
      mediaSpot: null,
      errorShown: false,
    });
    expect(types(actions)).toEqual(["clearError", "reloadSource"]);
    expect(only(actions, "reloadSource")).toEqual({
      type: "reloadSource",
      position: 100,
      autoplay: true,
    });
  });

  it("Retry without an error reloads without clearError", () => {
    const { actions } = run(playingAt(), [{ type: "userRetry" }]);
    expect(types(actions)).toEqual(["reloadSource"]);
  });

  it("Retry while offline waits for online", () => {
    const { state, actions } = run(inPhase("offline"), [{ type: "userRetry" }]);
    expect(state).toMatchObject({ phase: "offline", needsReload: true });
    expect(types(actions)).toEqual([]);
  });

  it("loaded while paused after a reload ends the recovery", () => {
    const { state, actions } = run(pausedAt(), [
      segFail,
      { type: "retryTimerFired", timerId: 1 },
      { type: "loaded" },
    ]);
    expect(state).toMatchObject({ phase: "paused", pending: null, errorShown: false });
    expect(types(actions).at(-1)).toBe("clearError");
  });

  it("loaded while paused and a timer runs keeps the timer", () => {
    const { state } = run(pausedAt(), [segFail, { type: "loaded" }]);
    expect(state.pending).toMatchObject({ kind: "timer" });
  });
});

describe("log actions", () => {
  it("every handled event logs first, with from and to", () => {
    const { actions } = run(playingAt(), [{ type: "offline" }]);
    expect(actions[0]).toEqual({
      type: "log",
      level: "warn",
      message: "offline [playing -> offline]",
      from: "playing",
      to: "offline",
    });
  });

  it.each<[RecoveryEvent, string]>([
    [{ type: "linksRefreshFailed" }, "warn"],
    [{ type: "play" }, "info"],
    [{ type: "userRetry" }, "info"],
  ])("level of %o is %s", (event, level) => {
    const { actions } = run(playingAt(), [event]);
    expect(actions[0]).toMatchObject({ type: "log", level });
  });

  it("is deterministic: same input, same output", () => {
    const steps: RecoveryEvent[] = [segFail, { type: "retryTimerFired", timerId: 1 }, decode(100)];
    expect(run(playingAt(), steps)).toEqual(run(playingAt(), steps));
  });

  it("uses the injected random source for jitter", () => {
    const config = createConfig({ jitter: 0.5 });
    const low = transition(playingAt(), segFail, { now: 0, random: () => 0, config });
    expect(only(low.actions, "scheduleRetry").delayMs).toBe(500);
  });
});

describe("broken segment ranges (roadmap step 22)", () => {
  const ahead = { contentType: "video", start: 20.2, duration: 4 };
  const appendError = (position: number, segment = ahead): RecoveryEvent => ({
    type: "mediaError",
    fatal: true,
    position,
    segment,
    detail: "shaka 3/3016",
  });

  it("retries a broken segment far ahead once at the play position", () => {
    const { state, actions } = run(playingAt(2), [appendError(2)]);
    expect(types(actions)).toEqual(["reloadSource", "showError"]);
    expect(only(actions, "reloadSource")).toEqual({
      type: "reloadSource",
      position: 2,
      autoplay: true,
    });
    expect(only(actions, "showError")).toMatchObject({
      summary: "Video decode error at 0:20, recovering",
      details: { position: 20.2, segment: ahead },
    });
    expect(state).toMatchObject({ phase: "recovering", position: 2, badSegments: [] });
  });

  it("marks it bad on the second failure and keeps playing good video", () => {
    const { state, actions } = run(playingAt(2), [appendError(2), appendError(2.5)]);
    expect(types(actions)).toEqual([
      "reloadSource",
      "showError",
      "dropSegment",
      "reloadSource",
      "showError",
    ]);
    expect(only(actions, "dropSegment")).toEqual({ type: "dropSegment", segment: ahead });
    expect(actions.filter((a) => a.type === "reloadSource").at(-1)).toEqual({
      type: "reloadSource",
      position: 2.5,
      autoplay: true,
    });
    expect(state).toMatchObject({ position: 2.5, badSegments: [ahead] });
  });

  it("skips only the bad range when playback reaches it", () => {
    const marked = run(playingAt(2), [appendError(2), appendError(2)]).state;
    const before = run(marked, [{ type: "playing" }, { type: "progress", currentTime: 19 }]);
    expect(types(before.actions)).not.toContain("skipTo");
    const { state, actions } = run(before.state, [{ type: "progress", currentTime: 19.8 }]);
    expect(only(actions, "skipTo")).toEqual({ type: "skipTo", position: 24.2, seek: true });
    expect(only(actions, "showError")).toMatchObject({
      nextStep: "skipSegment",
      summary: "Skipped a broken part of the video: 0:20 to 0:24",
    });
    expect(state).toMatchObject({ phase: "playing", position: 24.2 });
    const after = run(state, [{ type: "progress", currentTime: 24.3 }]);
    expect(after.state.phase).toBe("playing");
    expect(types(after.actions)).toEqual([]);
  });

  it("skips with a reload while a reload is still pending", () => {
    const marked = run(playingAt(2), [appendError(2), appendError(2)]).state;
    expect(marked.pending).toEqual({ kind: "source" });
    const { state, actions } = run(marked, [{ type: "progress", currentTime: 21 }]);
    expect(only(actions, "skipTo")).toEqual({ type: "skipTo", position: 24.2 });
    expect(state).toMatchObject({ phase: "recovering", pending: { kind: "media" } });
  });

  it("skips a bad range at the play position to its end, not a fixed length", () => {
    const start = { contentType: "video", start: 0.2, duration: 4 };
    const { state, actions } = run(playingAt(0), [appendError(0, start), appendError(0, start)]);
    expect(types(actions)).toEqual([
      "reloadSource",
      "showError",
      "dropSegment",
      "skipTo",
      "showError",
    ]);
    expect(only(actions, "skipTo").position).toBeCloseTo(4.2, 6);
    expect(state.badSegments).toEqual([start]);
  });

  it("skips when a seek lands inside a bad range", () => {
    const marked = run(playingAt(2), [appendError(2), appendError(2), { type: "playing" }]).state;
    const { actions } = run(marked, [
      { type: "seek", position: 21 },
      { type: "progress", currentTime: 21 },
    ]);
    expect(only(actions, "skipTo").position).toBeCloseTo(24.2, 6);
  });

  it("does not skip a bad range behind the playhead, offline or while a timer runs", () => {
    const marked = run(playingAt(2), [appendError(2), appendError(2), { type: "playing" }]).state;
    expect(types(run(marked, [{ type: "progress", currentTime: 30 }]).actions)).toEqual([]);
    const offline = run(marked, [{ type: "offline" }]).state;
    expect(types(run(offline, [{ type: "progress", currentTime: 21 }]).actions)).toEqual([]);
    const timer = run(marked, [segFail]).state;
    expect(types(run(timer, [{ type: "progress", currentTime: 21 }]).actions)).toEqual([]);
  });

  it("counts each segment on its own", () => {
    const other = { contentType: "video", start: 24.2, duration: 4 };
    const audio = { contentType: "audio", start: 20.2, duration: 4 };
    const { state, actions } = run(playingAt(2), [
      appendError(2),
      appendError(2, other),
      appendError(2, audio),
    ]);
    expect(types(actions)).not.toContain("dropSegment");
    expect(state.mediaSpot).toMatchObject({ count: 1, segment: audio });
  });

  it("keeps one entry per bad range and the give-up limit as a safety net", () => {
    const config = createConfig({ maxMediaRecoveries: 4 });
    const { state, actions } = run(
      playingAt(2),
      [appendError(2), appendError(2), appendError(2), appendError(2), appendError(2)],
      config,
    );
    expect(state.badSegments).toEqual([ahead]);
    expect(types(actions).filter((t) => t === "dropSegment")).toHaveLength(3);
    expect(state.phase).toBe("failed");
  });

  it("keeps bad ranges after Retry", () => {
    const marked = run(playingAt(2), [appendError(2), appendError(2)]).state;
    expect(run(marked, [{ type: "userRetry" }]).state.badSegments).toEqual([ahead]);
  });

  it("retries more often when configured", () => {
    const config = createConfig({ segmentRetries: 2 });
    const { actions } = run(playingAt(2), [appendError(2), appendError(2)], config);
    expect(types(actions)).toEqual(["reloadSource", "showError", "reloadSource", "showError"]);
  });
});
