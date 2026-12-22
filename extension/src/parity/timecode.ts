import type { Clock } from "../storage/clock";

/** Timing rules of Boosty's resume-position saving; see ADR 009. */
export interface TimecodeRules {
  /** Periodic save while playing, ms. Boosty: 60 s. */
  readonly intervalMs: number;
  /** One save when playback first passes this second. Boosty: 10. */
  readonly startThresholdSec: number;
  /** Delay of the save after pause or seek, ms. Boosty: 3 s. */
  readonly deferredDelayMs: number;
  /** Delay of the save after the threshold or 0 s, ms. Boosty: 100 ms. */
  readonly thresholdDelayMs: number;
}

export const DEFAULT_TIMECODE_RULES: TimecodeRules = {
  intervalMs: 60_000,
  startThresholdSec: 10,
  deferredDelayMs: 3000,
  thresholdDelayMs: 100,
};

export interface TimecodeDeps {
  readonly clock: Clock;
  /** Video duration in seconds; a save needs `0 <= t <= duration`. */
  readonly duration: number;
  /** Sends `time_code` (whole seconds). */
  readonly save: (seconds: number) => unknown;
  readonly rules?: TimecodeRules;
}

/**
 * Decides when to send the resume position, like Boosty's player does.
 * 1. First play: save at once (usually 0).
 * 2. Passing the start threshold: save after 100 ms.
 * 3. While playing: save every 60 s.
 * 4. Pause or seek: save after 3 s; one pending save at a time.
 * 5. End and dispose: save at once.
 * A save is skipped when the whole second did not change.
 */
export class TimecodeTracker {
  private readonly rules: TimecodeRules;
  private position = 0;
  private started = false;
  private aboveThreshold = false;
  private lastSaved: number | undefined = undefined;
  private deferredTimer: unknown = undefined;
  private intervalTimer: unknown = undefined;
  private readonly oneShots = new Set<unknown>();

  constructor(private readonly deps: TimecodeDeps) {
    this.rules = deps.rules ?? DEFAULT_TIMECODE_RULES;
  }

  /** Playback will start at `currentTime` (a resume point); no save. */
  resumeAt(currentTime: number): void {
    this.position = currentTime;
    this.aboveThreshold = currentTime > this.rules.startThresholdSec;
  }

  /** Playback starts or resumes. */
  play(): void {
    if (!this.started) {
      this.started = true;
      this.saveNow();
    }
    this.startInterval();
  }

  /** A `timeupdate`. */
  progress(currentTime: number): void {
    this.position = currentTime;
    if (!this.started) {
      return;
    }
    let trigger = currentTime === 0;
    if (currentTime > this.rules.startThresholdSec && !this.aboveThreshold) {
      this.aboveThreshold = true;
      trigger = true;
    } else if (currentTime < this.rules.startThresholdSec) {
      this.aboveThreshold = false;
    }
    if (trigger) {
      this.later(this.rules.thresholdDelayMs);
    }
  }

  pause(): void {
    this.deferred();
    this.stopInterval();
  }

  seek(to: number): void {
    this.position = to;
    if (this.started) {
      this.deferred();
    }
  }

  ended(): void {
    this.saveNow();
    this.stopInterval();
  }

  /** The player goes away. */
  dispose(): void {
    if (this.started) {
      this.saveNow();
    }
    this.stopInterval();
    this.clearDeferred();
    for (const handle of this.oneShots) {
      this.deps.clock.clearTimeout(handle);
    }
    this.oneShots.clear();
  }

  /** Saves the current position unless invalid or unchanged. */
  saveNow(): void {
    const seconds = Math.floor(this.position);
    const valid = seconds >= 0 && this.deps.duration > 0 && seconds <= this.deps.duration;
    if (!valid || seconds === this.lastSaved) {
      return;
    }
    this.clearDeferred();
    this.lastSaved = seconds;
    this.deps.save(seconds);
  }

  private deferred(): void {
    if (this.deferredTimer !== undefined) {
      return;
    }
    this.deferredTimer = this.deps.clock.setTimeout(() => {
      this.deferredTimer = undefined;
      this.saveNow();
    }, this.rules.deferredDelayMs);
  }

  private later(ms: number): void {
    const handle = this.deps.clock.setTimeout(() => {
      this.oneShots.delete(handle);
      this.saveNow();
    }, ms);
    this.oneShots.add(handle);
  }

  private clearDeferred(): void {
    if (this.deferredTimer !== undefined) {
      this.deps.clock.clearTimeout(this.deferredTimer);
      this.deferredTimer = undefined;
    }
  }

  private startInterval(): void {
    this.stopInterval();
    this.intervalTimer = this.deps.clock.setTimeout(() => {
      this.intervalTimer = undefined;
      this.saveNow();
      this.startInterval();
    }, this.rules.intervalMs);
  }

  private stopInterval(): void {
    if (this.intervalTimer !== undefined) {
      this.deps.clock.clearTimeout(this.intervalTimer);
      this.intervalTimer = undefined;
    }
  }
}
