import type { BoostyResult, VideoSource } from "../boosty/types";
import { describeBoostyError } from "../boosty/describe";
import type { StreamKind } from "../parity/policy";
import type { ParityClient } from "../parity/types";
import type { Clock } from "../storage/clock";
import type { PositionSaver } from "../storage/positions";
import {
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  type Quality,
  type Settings,
} from "../storage/settings";
import { switchMessage } from "./backup/messages";
import {
  type BackupEvent,
  createBackupState,
  isSlowSample,
  nextBackup,
  type ServerName,
  type Switch,
} from "./backup/policy";
import { createEmitter } from "./emitter";
import {
  ErrorCategory,
  errorDetail,
  isInterruption,
  isUnsupportedSource,
  mapEngineError,
  toEngineError,
} from "./errors";
import { pickHeight } from "./quality";
import { DEFAULT_CONFIG } from "./recovery/config";
import { createInitialState, transition } from "./recovery/machine";
import type {
  RecoveryAction,
  RecoveryConfig,
  RecoveryEvent,
  RecoveryState,
} from "./recovery/types";
import { INITIAL_HEALTH, updateHealth } from "./stats/health";
import { streamOf, streamOrder } from "./streams";
import type {
  Engine,
  EngineEvent,
  MediaLike,
  NetworkSignals,
  PlayerEvents,
  PlayerState,
  PlayerStats,
  ServerInfo,
  StreamChoice,
  Unsubscribe,
} from "./types";

/** Period of `stallTick` and of the `stats` event, ms (ADR 005, 14.4). */
export const STALL_TICK_MS = 1000;
/** A reload's seek counts as landed within this many seconds of the target. */
export const SEEK_TOLERANCE_SEC = 1;
/** Seeks closer together than this, ms, are one viewer seek. */
export const SEEK_SETTLE_MS = 500;
/** Seeks shorter than this, seconds, are engine nudges, not viewer seeks. */
export const MIN_VIEWER_SEEK_SEC = 1;
/** Settings writes wait this long, ms, so a dragged slider writes once. */
export const SETTINGS_SAVE_DELAY_MS = 500;

/** Settings the session applies and saves. */
export type PlaybackSettings = Pick<Settings, "playbackRate" | "quality" | "volume" | "muted">;

/** Options of {@link createSession}. */
export interface SessionOptions {
  readonly engine: Engine;
  readonly media: MediaLike;
  /** Sources from the post API; replaced after a link refresh. */
  readonly video: VideoSource;
  /** Fetches fresh sources for this video (ADR 004). */
  readonly refresh: () => Promise<BoostyResult<VideoSource>>;
  readonly clock: Clock;
  readonly network: NetworkSignals;
  readonly settings: PlaybackSettings;
  /** Persists a settings change; never throws. */
  readonly saveSettings: (patch: Partial<PlaybackSettings>) => void;
  /** Where the first load starts, seconds (UC-06). */
  readonly startPosition: number;
  readonly positionSaver?: PositionSaver;
  readonly parity?: ParityClient;
  readonly recovery?: RecoveryConfig;
  readonly random?: () => number;
  /** Streams to try in order; defaults to the request policy. */
  readonly streams?: readonly StreamKind[];
}

/** One playing video: engine, recovery machine, settings and parity glue. */
export interface Session {
  /** Loads the source and plays; the first call only (viewer pressed play). */
  start(): void;
  /** Viewer pressed Retry on the error overlay. */
  retry(): void;
  /** Plays or pauses; starts the session when needed. */
  togglePlay(): void;
  /** Viewer seek by `seconds`, clamped to the video. */
  seekBy(seconds: number): void;
  setVolume(volume: number): void;
  setRate(rate: number): void;
  state(): PlayerState;
  /** Current sources; fresh after a link refresh. */
  source(): VideoSource;
  /** Server in use; null when the video has no backup server (step 23). */
  server(): ServerInfo | null;
  /** Viewer picks the server; keeps position and play state. */
  setServer(server: ServerName): void;
  on<K extends keyof PlayerEvents>(
    type: K,
    listener: (payload: PlayerEvents[K]) => void,
  ): Unsubscribe;
  /** Saves the position, flushes pings and frees the engine. Safe to call twice. */
  dispose(): Promise<void>;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Host of `url`, lower-cased; empty when it does not parse. */
function hostOf(url: string): string {
  try {
    return new URL(url).host.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Creates a session; nothing loads until {@link Session.start}.
 * Follows the adapter duties of ADR 005, section 14.
 */
export function createSession(options: SessionOptions): Session {
  const { engine, media, clock, parity, positionSaver } = options;
  const config = options.recovery ?? DEFAULT_CONFIG;
  const random = options.random ?? Math.random;
  const order = options.streams ?? streamOrder();
  const emitter = createEmitter<PlayerEvents>();

  let video = options.video;
  let started = false;
  let disposed = false;
  let machine: RecoveryState = createInitialState({
    position: options.startPosition,
    autoplay: true,
    now: clock.now(),
  });
  let buffering = false;
  let streamIndex = -1;
  let stream: StreamChoice | undefined;
  let hasPlayed = false;

  // Settings as the viewer last chose them.
  let quality: Quality = options.settings.quality;
  let rate = clamp(options.settings.playbackRate, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
  /** Height we picked for `quality` when the exact one is missing; not a viewer choice. */
  let pickedHeight: number | undefined;
  let pendingSettings: Partial<PlaybackSettings> = {};
  let settingsTimer: unknown;

  // Load bookkeeping.
  let loadToken = 0;
  /** A reload of ours runs: its pause and play events are not the viewer's. */
  let internal = false;
  /** Progress is held until the media reaches this time (ADR 005, 14.2). */
  let holdAt: number | undefined;
  let loadResolved = false;
  const seenErrors = new WeakSet<object>();

  // Viewer seek tracking.
  let lastTime = options.startPosition;
  let seekFrom: number | undefined;
  let seekTimer: unknown;

  // Backup server (roadmap step 23).
  let backup = createBackupState();
  let health = INITIAL_HEALTH;

  const timers = new Map<number, unknown>();
  let tickTimer: unknown;
  const unsubscribes: Unsubscribe[] = [];

  const log = (level: "info" | "warn" | "error", message: string): void => {
    emitter.emit("log", { at: clock.now(), level, message });
  };

  const snapshot = (): PlayerState => ({
    started,
    phase: machine.phase,
    buffering,
    stream: stream?.kind ?? null,
    position: machine.position,
  });

  const emitState = (): void => {
    emitter.emit("state", snapshot());
  };

  // ---- backup server ----------------------------------------------------------

  const serverInfo = (): ServerInfo | null => {
    const backupHost = video.failoverHost?.trim().toLowerCase() ?? "";
    const mainHost = hostOf(stream?.url ?? video.dash ?? video.hls ?? "");
    if (backupHost === "" || mainHost === "" || backupHost === mainHost) {
      return null;
    }
    const active = backup.active;
    return {
      active,
      host: active === "backup" ? backupHost : mainHost,
      mainHost,
      backupHost,
      manual: backup.manual,
    };
  };

  /** Points the request filter at the active host; requests to the other one move. */
  const applyHostRule = (info: ServerInfo): void => {
    const other = info.active === "backup" ? info.mainHost : info.backupHost;
    engine.setHostRule?.({ from: [other], to: info.host });
  };

  /** Reload at the current spot so the switch takes effect now. */
  const reloadHere = (): void => {
    if (!started) {
      return;
    }
    switch (machine.phase) {
      case "failed":
        dispatch({ type: "userRetry" });
        break;
      case "recovering":
      case "offline":
        // The pending retry or the `online` reload uses the new host.
        break;
      case "loading":
      case "playing":
      case "paused":
      case "stalled":
        loadAt(finiteOr(media.currentTime, machine.position), machine.wantsPlay, true);
        break;
    }
  };

  const doSwitch = (to: Switch, info: ServerInfo): void => {
    applyHostRule(info);
    health = INITIAL_HEALTH;
    log(to.reason === "manual" ? "info" : "warn", switchMessage({ ...info, reason: to.reason }));
    emitter.emit("server", { ...info, reason: to.reason });
    if (to.reason !== "network" && to.reason !== "refresh") {
      reloadHere();
    }
  };

  const feedBackup = (event: BackupEvent): void => {
    if (serverInfo() === null) {
      return;
    }
    const result = nextBackup(backup, event, clock.now());
    backup = result.state;
    const info = serverInfo();
    if (result.switchTo !== undefined && info !== null) {
      doSwitch(result.switchTo, info);
    }
  };

  // ---- settings -------------------------------------------------------------

  const flushSettings = (): void => {
    if (settingsTimer !== undefined) {
      clock.clearTimeout(settingsTimer);
      settingsTimer = undefined;
    }
    const patch = pendingSettings;
    pendingSettings = {};
    if (Object.keys(patch).length > 0) {
      options.saveSettings(patch);
    }
  };

  const saveSoon = (patch: Partial<PlaybackSettings>): void => {
    pendingSettings = { ...pendingSettings, ...patch };
    settingsTimer ??= clock.setTimeout(() => {
      settingsTimer = undefined;
      flushSettings();
    }, SETTINGS_SAVE_DELAY_MS);
  };

  const applyQuality = (): void => {
    pickedHeight = undefined;
    if (quality === "auto") {
      if (!engine.isAutoQuality()) {
        engine.setAutoQuality();
      }
      return;
    }
    const height = pickHeight(
      engine.qualities().map((track) => track.height),
      quality,
    );
    if (height !== undefined) {
      pickedHeight = height === quality ? undefined : height;
      engine.selectQuality(height);
    }
  };

  const onQualityEvent = (): void => {
    // Shaka reports its ABR setup during load; only later changes are choices.
    if (!loadResolved || internal) {
      return;
    }
    let next: Quality = "auto";
    if (!engine.isAutoQuality()) {
      const active = engine.qualities().find((track) => track.active);
      if (active === undefined) {
        return;
      }
      next = active.height;
    }
    if (next === quality || (next !== "auto" && next === pickedHeight)) {
      return;
    }
    pickedHeight = undefined;
    quality = next;
    log("info", `Quality set to ${next === "auto" ? "auto" : `${String(next)}p`}`);
    saveSoon({ quality: next });
  };

  const onRateEvent = (): void => {
    const next = engine.rate();
    if (next < MIN_PLAYBACK_RATE || next > MAX_PLAYBACK_RATE || next === rate) {
      return;
    }
    rate = next;
    saveSoon({ playbackRate: next });
  };

  // ---- recovery machine -----------------------------------------------------

  const queue: RecoveryEvent[] = [];
  let dispatching = false;

  const dispatch = (event: RecoveryEvent): void => {
    if (disposed) {
      return;
    }
    queue.push(event);
    if (dispatching) {
      return;
    }
    dispatching = true;
    try {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const before = machine.phase;
        const result = transition(machine, next, { now: clock.now(), random, config });
        machine = result.state;
        for (const action of result.actions) {
          run(action);
        }
        if (machine.phase !== before) {
          emitState();
        }
      }
    } finally {
      dispatching = false;
    }
  };

  const reportError = (raw: unknown): void => {
    if (typeof raw === "object" && raw !== null) {
      if (seenErrors.has(raw)) {
        return;
      }
      seenErrors.add(raw);
    }
    const error = toEngineError(raw);
    if (isInterruption(error)) {
      return;
    }
    const event = mapEngineError(error, finiteOr(media.currentTime, machine.position));
    if (event === null) {
      log("warn", `Ignored engine error ${errorDetail(error)}`);
      return;
    }
    // An append error may come from a segment far ahead: blame it, not the playhead.
    const range = error.category === ErrorCategory.MEDIA ? engine.appendingSegment?.() : undefined;
    if (event.type === "mediaError" && range !== undefined) {
      const segment = {
        contentType: range.contentType,
        start: range.start,
        duration: range.end - range.start,
      };
      dispatch({ ...event, segment });
      return;
    }
    dispatch(event);
  };

  /** Picks the next stream that the post has, from `from` on. */
  const selectStream = (from: number): boolean => {
    for (let index = from; index < order.length; index++) {
      const kind = order[index];
      const choice = kind === undefined ? undefined : streamOf(video, kind, quality);
      if (choice !== undefined) {
        streamIndex = index;
        stream = choice;
        return true;
      }
    }
    return false;
  };

  const releaseHold = (): void => {
    holdAt = undefined;
  };

  const finishLoad = (token: number): void => {
    if (token === loadToken) {
      internal = false;
    }
  };

  /** Loads the current stream at `position`; `viaRecovery` marks our own reloads. */
  const loadAt = (position: number, autoplay: boolean, viaRecovery: boolean): void => {
    const choice = stream;
    if (choice === undefined) {
      return;
    }
    const token = ++loadToken;
    internal = viaRecovery;
    holdAt = position;
    loadResolved = false;
    log("info", `Loading ${choice.kind} at ${position.toFixed(1)} s`);
    engine.load(choice.url, position, choice.mimeType).then(
      () => {
        if (disposed || token !== loadToken) {
          return;
        }
        loadResolved = true;
        applyQuality();
        if (engine.rate() !== rate) {
          engine.setRate(rate);
        }
        dispatch({ type: "loaded", duration: finiteOr(media.duration, video.duration) });
        emitState();
        if (!viaRecovery && !hasPlayed) {
          parity?.onResumeAt(position);
        }
        if (!autoplay) {
          finishLoad(token);
          return;
        }
        media.play().then(
          () => {
            finishLoad(token);
          },
          (error: unknown) => {
            finishLoad(token);
            log("warn", `Play was refused: ${String(error)}`);
          },
        );
      },
      (raw: unknown) => {
        if (disposed || token !== loadToken) {
          return;
        }
        finishLoad(token);
        const error = toEngineError(raw);
        if (isInterruption(error)) {
          return;
        }
        if (!hasPlayed && isUnsupportedSource(error) && selectStream(streamIndex + 1)) {
          log("warn", `Stream failed (${errorDetail(error)}); trying ${stream?.kind ?? ""}`);
          loadAt(position, autoplay, viaRecovery);
          return;
        }
        reportError(raw);
      },
    );
  };

  const refreshLinks = async (): Promise<void> => {
    const result = await options.refresh();
    if (disposed) {
      return;
    }
    if (result.ok) {
      video = result.value;
      const kind = stream?.kind;
      const fresh = kind === undefined ? undefined : streamOf(video, kind, quality);
      if (fresh !== undefined) {
        stream = fresh;
      } else {
        selectStream(0);
      }
      // Before the machine reloads, so the reload already uses the main host.
      feedBackup({ type: "linksRefreshed" });
      dispatch({ type: "linksRefreshed" });
    } else {
      dispatch({ type: "linksRefreshFailed", reason: describeBoostyError(result.error) });
    }
  };

  function run(action: RecoveryAction): void {
    switch (action.type) {
      case "log":
        log(action.level, action.message);
        break;
      case "scheduleRetry": {
        feedBackup({ type: "retry", afterRefresh: action.attempt > config.refreshLinksAtAttempt });
        const id = action.timerId;
        timers.set(
          id,
          clock.setTimeout(() => {
            timers.delete(id);
            dispatch({ type: "retryTimerFired", timerId: id });
          }, action.delayMs),
        );
        break;
      }
      case "reloadSource":
        loadAt(action.position, action.autoplay, true);
        break;
      case "recoverMediaError":
      case "swapAudioCodec":
        // Shaka has no in-place media recovery: reload at the kept position.
        loadAt(machine.position, machine.wantsPlay, true);
        break;
      case "skipTo":
        if (action.seek === true && loadResolved) {
          // Shaka still streams: seek, held like a reload so it is not the viewer's.
          holdAt = action.position;
          media.currentTime = action.position;
          break;
        }
        // A reload, not a seek: after a fatal error Shaka stops streaming.
        loadAt(action.position, machine.wantsPlay, true);
        break;
      case "dropSegment": {
        // The machine drops only segments the engine named, so the type is known.
        const { contentType, start, duration } = action.segment;
        if (contentType !== undefined) {
          engine.dropSegment?.({ contentType, start, end: start + duration });
        }
        break;
      }
      case "refreshLinks":
        void refreshLinks();
        break;
      case "showError":
        emitter.emit("error", action);
        break;
      case "clearError":
        emitter.emit("errorCleared", undefined);
        break;
    }
  }

  // ---- media events ---------------------------------------------------------

  const flushSeek = (): void => {
    if (seekTimer !== undefined) {
      clock.clearTimeout(seekTimer);
      seekTimer = undefined;
    }
    const from = seekFrom;
    seekFrom = undefined;
    const to = finiteOr(media.currentTime, lastTime);
    lastTime = to;
    if (from !== undefined && Math.abs(to - from) >= MIN_VIEWER_SEEK_SEC) {
      parity?.onSeek(from, to);
    }
  };

  const onTimeUpdate = (): void => {
    const time = media.currentTime;
    if (!Number.isFinite(time)) {
      return;
    }
    if (holdAt !== undefined) {
      if (!loadResolved || Math.abs(time - holdAt) > SEEK_TOLERANCE_SEC) {
        return;
      }
      releaseHold();
    }
    if (seekFrom === undefined) {
      lastTime = time;
    }
    dispatch({ type: "progress", currentTime: time });
    parity?.onProgress(time);
    positionSaver?.update(time, finiteOr(media.duration, video.duration));
  };

  const listeners: Record<string, () => void> = {
    play: () => {
      if (!started) {
        start();
        return;
      }
      if (internal || !loadResolved) {
        return;
      }
      dispatch({ type: "play" });
      parity?.onPlay();
    },
    playing: () => {
      hasPlayed = true;
      dispatch({ type: "playing" });
    },
    pause: () => {
      if (!started || internal || !loadResolved) {
        return;
      }
      dispatch({ type: "pause" });
      flushSeek();
      if (!media.ended) {
        parity?.onPause();
      }
      positionSaver?.update(
        finiteOr(media.currentTime, lastTime),
        finiteOr(media.duration, video.duration),
      );
      void positionSaver?.flush();
    },
    timeupdate: onTimeUpdate,
    seeking: () => {
      if (!started || holdAt !== undefined || internal) {
        return;
      }
      seekFrom ??= lastTime;
      // Offline, a seek into unbuffered video sends no timeupdate (ADR 010, risk 6).
      const target = media.currentTime;
      if (Number.isFinite(target)) {
        dispatch({ type: "seek", position: target });
      }
      if (seekTimer !== undefined) {
        clock.clearTimeout(seekTimer);
      }
      seekTimer = clock.setTimeout(() => {
        seekTimer = undefined;
        flushSeek();
      }, SEEK_SETTLE_MS);
    },
    seeked: () => {
      if (holdAt !== undefined && loadResolved) {
        // The reload's start seek landed, maybe not exactly on the target.
        releaseHold();
        onTimeUpdate();
      }
    },
    ended: () => {
      if (!started) {
        return;
      }
      flushSeek();
      parity?.onEnded();
      positionSaver?.update(
        finiteOr(media.currentTime, lastTime),
        finiteOr(media.duration, video.duration),
      );
      void positionSaver?.flush();
    },
    volumechange: () => {
      saveSoon({ volume: clamp(media.volume, 0, 1), muted: media.muted });
    },
  };

  const onEngineEvent = (event: EngineEvent): void => {
    switch (event.type) {
      case "error":
        reportError(event.error);
        break;
      case "buffering":
        buffering = event.buffering;
        emitState();
        break;
      case "stall":
        log("warn", "Engine saw a stall and nudged the playhead");
        break;
      case "gapJumped":
        log("info", "Jumped over a gap in the buffer");
        break;
      case "quality":
        onQualityEvent();
        break;
      case "rate":
        onRateEvent();
        break;
    }
  };

  /** One slow-download sample for the backup policy, only while the viewer watches. */
  const sampleSpeed = (stats: PlayerStats): void => {
    health = updateHealth(health, stats);
    // From the play press on: a start or stall reload that waits on a slow host counts.
    const watching =
      machine.wantsPlay &&
      (machine.phase === "loading" || machine.phase === "playing" || machine.phase === "stalled");
    if (!watching) {
      feedBackup({ type: "idle" });
      return;
    }
    const slow = isSlowSample({
      level: health.level,
      bufferedAhead: stats.bufferedAhead,
      // A stall reload that has not played yet waits for data too.
      waiting: buffering || machine.phase === "stalled" || !loadResolved,
    });
    feedBackup({ type: "sample", slow });
  };

  const emitStats = (): void => {
    const time = finiteOr(media.currentTime, 0);
    const ranges = engine.buffered();
    const ahead = ranges.find((range) => range.start <= time + 0.1 && range.end >= time);
    const server = serverInfo();
    const stats: PlayerStats = {
      ...engine.stats(),
      currentTime: time,
      bufferedAhead: ahead === undefined ? 0 : Math.max(0, ahead.end - time),
      buffered: ranges,
      ...(server === null ? {} : { server }),
    };
    if (server !== null) {
      sampleSpeed(stats);
    }
    emitter.emit("stats", stats);
  };

  const tick = (): void => {
    tickTimer = clock.setTimeout(tick, STALL_TICK_MS);
    dispatch({ type: "stallTick" });
    emitStats();
  };

  // ---- wiring ---------------------------------------------------------------

  media.volume = clamp(options.settings.volume, 0, 1);
  media.muted = options.settings.muted;
  for (const [type, listener] of Object.entries(listeners)) {
    media.addEventListener(type, listener);
    unsubscribes.push(() => {
      media.removeEventListener(type, listener);
    });
  }
  unsubscribes.push(engine.subscribe(onEngineEvent));

  function start(): void {
    if (started || disposed) {
      return;
    }
    started = true;
    machine = createInitialState({
      position: options.startPosition,
      autoplay: true,
      now: clock.now(),
    });
    unsubscribes.push(
      options.network.subscribe((online) => {
        dispatch({ type: online ? "online" : "offline" });
      }),
    );
    if (!selectStream(0)) {
      log("error", "The post has no playable stream");
      emitState();
      return;
    }
    tickTimer = clock.setTimeout(tick, STALL_TICK_MS);
    emitState();
    loadAt(options.startPosition, true, false);
    if (!options.network.isOnline()) {
      dispatch({ type: "offline" });
    }
  }

  return {
    start,
    retry: () => {
      dispatch({ type: "userRetry" });
    },
    togglePlay: () => {
      if (!started) {
        start();
      } else if (media.paused) {
        void media.play().catch((error: unknown) => {
          log("warn", `Play was refused: ${String(error)}`);
        });
      } else {
        media.pause();
      }
    },
    seekBy: (seconds) => {
      if (!started || !loadResolved) {
        return;
      }
      const duration = finiteOr(media.duration, video.duration);
      media.currentTime = clamp(finiteOr(media.currentTime, 0) + seconds, 0, duration);
    },
    setVolume: (volume) => {
      // Rounded so key steps do not drift (0.8999…).
      media.volume = Math.round(clamp(volume, 0, 1) * 100) / 100;
      if (media.volume > 0 && media.muted) {
        media.muted = false;
      }
    },
    setRate: (next) => {
      const value = clamp(next, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
      if (started && loadResolved) {
        engine.setRate(value);
      }
      if (value !== rate) {
        rate = value;
        saveSoon({ playbackRate: value });
      }
    },
    state: snapshot,
    source: () => video,
    server: serverInfo,
    setServer: (server) => {
      feedBackup({ type: "manual", server });
    },
    on: (type, listener) => emitter.on(type, listener),
    dispose: async () => {
      if (disposed) {
        return;
      }
      if (started) {
        flushSeek();
        positionSaver?.update(
          finiteOr(media.currentTime, lastTime),
          finiteOr(media.duration, video.duration),
        );
      }
      disposed = true;
      for (const handle of timers.values()) {
        clock.clearTimeout(handle);
      }
      timers.clear();
      if (tickTimer !== undefined) {
        clock.clearTimeout(tickTimer);
      }
      for (const unsubscribe of unsubscribes.splice(0)) {
        unsubscribe();
      }
      flushSettings();
      parity?.dispose();
      emitter.clear();
      const saved = positionSaver?.flush();
      positionSaver?.dispose();
      try {
        await Promise.all([saved, engine.destroy()]);
      } catch {
        // The engine may already be gone; nothing else to free.
      }
    },
  };
}
