/**
 * Types of the player core (ADR 010).
 *
 * The session talks to an {@link Engine} and a {@link MediaLike}, never to
 * Shaka or `<video>` directly, so tests drive it with fakes.
 */
import type { StreamKind } from "../parity/policy";
import type { ServerName, SwitchReason } from "./backup/policy";
import type { Phase, RecoveryAction } from "./recovery/types";
import type { HostRule } from "./request-filter";

/** Stops a listener; safe to call twice. */
export type Unsubscribe = () => void;

/** A Shaka-style error as plain data (`shaka.util.Error` fits). */
export interface EngineError {
  readonly category: number;
  readonly code: number;
  /** 1 recoverable, 2 critical. */
  readonly severity: number;
  readonly data: readonly unknown[];
}

/** One selectable video quality. */
export interface QualityTrack {
  readonly height: number;
  readonly width: number | null;
  /** Bits per second. */
  readonly bandwidth: number;
  readonly active: boolean;
}

/** A buffered time range in seconds. */
export interface BufferedRange {
  readonly start: number;
  readonly end: number;
}

/** Engine numbers for the stats line (roadmap step 10). */
export interface EngineStats {
  /** Download speed estimate, bits per second; NaN when unknown. */
  readonly estimatedBandwidth: number;
  /** Bitrate of the playing stream, bits per second; NaN when unknown. */
  readonly streamBandwidth: number;
  readonly width: number;
  readonly height: number;
  /** Frames per second of the playing video, rounded; absent when unknown. */
  readonly frameRate?: number;
}

/** Time range of one media segment, in seconds (roadmap step 22). */
export interface SegmentRange {
  /** `video` or `audio`. */
  readonly contentType: string;
  readonly start: number;
  readonly end: number;
}

/** Engine events the session needs. */
export type EngineEvent =
  /** Any engine error; streaming errors come only through here. */
  | { readonly type: "error"; readonly error: EngineError }
  /** The engine waits for data, or stopped waiting. */
  | { readonly type: "buffering"; readonly buffering: boolean }
  /** The engine saw a stall and nudged the playhead. */
  | { readonly type: "stall" }
  /** The engine jumped over a gap in the buffer. */
  | { readonly type: "gapJumped" }
  /** The viewer or the session picked a quality, or toggled auto. */
  | { readonly type: "quality" }
  /** The logical playback rate changed. */
  | { readonly type: "rate" };

/** What the session needs from a playback engine (Shaka in production). */
export interface Engine {
  /** Loads `url` and starts streaming at `startTime`; rejects with an {@link EngineError}. */
  load(url: string, startTime: number, mimeType: string): Promise<void>;
  /** Stops and frees the engine for good. */
  destroy(): Promise<void>;
  /** Distinct video qualities, lowest first. */
  qualities(): QualityTrack[];
  /** True while the engine picks the quality (ABR). */
  isAutoQuality(): boolean;
  setAutoQuality(): void;
  /** Locks the quality of `height`; false when no such track. */
  selectQuality(height: number): boolean;
  /** Logical playback rate (not the 0 used while buffering). */
  rate(): number;
  setRate(rate: number): void;
  stats(): EngineStats;
  buffered(): BufferedRange[];
  subscribe(listener: (event: EngineEvent) => void): Unsubscribe;
  /** The oldest segment fetched but not yet appended: the suspect of an append error. */
  appendingSegment?(): SegmentRange | undefined;
  /** Feeds no bytes for this range from now on, so it never fails again. */
  dropSegment?(range: SegmentRange): void;
  /** Sends later requests of the named hosts to another host; null stops it. */
  setHostRule?(rule: HostRule | null): void;
}

/** The parts of `HTMLVideoElement` the session uses. */
export interface MediaLike extends EventTarget {
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  volume: number;
  muted: boolean;
  play(): Promise<void>;
  pause(): void;
}

/** Browser online state (`navigator.onLine` plus `online` and `offline`). */
export interface NetworkSignals {
  isOnline(): boolean;
  subscribe(listener: (online: boolean) => void): Unsubscribe;
}

/** One stream the session can load. */
export interface StreamChoice {
  readonly kind: StreamKind;
  readonly url: string;
  readonly mimeType: string;
}

/** Snapshot of the player for the UI and later steps. */
export interface PlayerState {
  /** False until the viewer presses play the first time. */
  readonly started: boolean;
  readonly phase: Phase;
  readonly buffering: boolean;
  readonly stream: StreamKind | null;
  readonly position: number;
}

/** Numbers for the stats line and buffered ranges (roadmap step 10). */
export interface PlayerStats extends EngineStats {
  readonly currentTime: number;
  /** Seconds buffered ahead of the playhead. */
  readonly bufferedAhead: number;
  readonly buffered: readonly BufferedRange[];
  /** Server in use; absent when the video has no backup server. */
  readonly server?: ServerInfo;
}

/** The server of a video with a backup host (roadmap step 23). */
export interface ServerInfo {
  readonly active: ServerName;
  /** Host in use now. */
  readonly host: string;
  readonly mainHost: string;
  readonly backupHost: string;
  /** The viewer picked the server; automatic switches are off. */
  readonly manual: boolean;
}

/** A server switch, for the toast and diagnostics. */
export interface ServerSwitch extends ServerInfo {
  readonly reason: SwitchReason;
}

/** A `showError` action of the recovery machine. */
export type ShowErrorAction = Extract<RecoveryAction, { type: "showError" }>;

/** Look of a toast: plain or an error. */
export type ToastLevel = "info" | "error";

/** Shows a toast of the error UI (roadmap step 9). */
export type Notify = (text: string, level: ToastLevel) => void;

/** A diagnostics log line (roadmap step 9). */
export interface PlayerLogEntry {
  readonly at: number;
  readonly level: "info" | "warn" | "error";
  readonly message: string;
}

/** Events of a player; see {@link PlayerHandle}. */
export interface PlayerEvents {
  /** Phase, buffering or stream changed. */
  state: PlayerState;
  /** An error to show: a toast when not fatal, an overlay when fatal (step 9). */
  error: ShowErrorAction;
  /** The error shown before is gone. */
  errorCleared: undefined;
  /** Once a second while started (step 10). */
  stats: PlayerStats;
  /** Diagnostics line (step 9). */
  log: PlayerLogEntry;
  /** The session moved to the other server (step 23). */
  server: ServerSwitch;
}

/** Listener of one player event. */
export type PlayerListener<K extends keyof PlayerEvents> = (payload: PlayerEvents[K]) => void;
