import { describe, expect, it } from "vitest";

import { FakeClock } from "../storage/test-clock";
import { DEFAULT_TIMECODE_RULES, TimecodeTracker, type TimecodeRules } from "./timecode";

function setup(duration = 2869, rules?: TimecodeRules) {
  const clock = new FakeClock();
  const saves: number[] = [];
  const tracker = new TimecodeTracker({
    clock,
    duration,
    save: (s) => saves.push(s),
    ...(rules === undefined ? {} : { rules }),
  });
  /** Plays from `from` for `seconds`, one `timeupdate` every 250 ms. */
  const playFor = (from: number, seconds: number): number => {
    let t = from;
    for (let i = 0; i < seconds * 4; i++) {
      clock.advance(250);
      t += 0.25;
      tracker.progress(t);
    }
    return t;
  };
  return { clock, saves, tracker, playFor };
}

describe("TimecodeTracker", () => {
  it("matches the captured sequence: 0, 10, then every 60 s", () => {
    const { saves, tracker, playFor } = setup();
    tracker.progress(0);
    tracker.play();
    expect(saves).toEqual([0]);
    playFor(0, 10.5);
    expect(saves).toEqual([0, 10]);
    playFor(10.5, 49.4);
    expect(saves).toEqual([0, 10, 59]);
    playFor(59.9, 60);
    expect(saves).toEqual([0, 10, 59, 119]);
  });

  it("ignores progress before the first play", () => {
    const { clock, saves, tracker } = setup();
    tracker.progress(20);
    clock.advance(1000);
    expect(saves).toEqual([]);
  });

  it("saves 3 s after a pause and stops the interval", () => {
    const { clock, saves, tracker, playFor } = setup();
    tracker.play();
    playFor(0, 5);
    tracker.pause();
    clock.advance(DEFAULT_TIMECODE_RULES.deferredDelayMs - 1);
    expect(saves).toEqual([0]);
    clock.advance(1);
    expect(saves).toEqual([0, 5]);
    clock.advance(120_000);
    expect(saves).toEqual([0, 5]);
  });

  it("keeps one pending deferred save", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.seek(100);
    clock.advance(1000);
    tracker.seek(200);
    clock.advance(2000);
    expect(saves).toEqual([0, 200]);
    clock.advance(5000);
    expect(saves).toEqual([0, 200]);
  });

  it("does not save on seek before the first play", () => {
    const { clock, saves, tracker } = setup();
    tracker.seek(100);
    clock.advance(5000);
    expect(saves).toEqual([]);
    tracker.play();
    expect(saves).toEqual([100]);
  });

  it("cancels a deferred save when a save runs earlier", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.seek(50);
    tracker.ended();
    expect(saves).toEqual([0, 50]);
    clock.advance(5000);
    expect(saves).toEqual([0, 50]);
  });

  it("saves again after going back below the threshold", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.progress(11);
    clock.advance(100);
    tracker.progress(3);
    tracker.progress(12);
    clock.advance(100);
    expect(saves).toEqual([0, 11, 12]);
  });

  it("saves when playback is back at 0", () => {
    const { clock, saves, tracker } = setup();
    tracker.seek(40);
    tracker.play();
    tracker.progress(0);
    clock.advance(100);
    expect(saves).toEqual([40, 0]);
  });

  it("skips an unchanged second", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.progress(0.4);
    tracker.pause();
    clock.advance(3000);
    expect(saves).toEqual([0]);
  });

  it("skips invalid positions and unknown duration", () => {
    const over = setup(30);
    over.tracker.seek(31);
    over.tracker.play();
    expect(over.saves).toEqual([]);

    const none = setup(0);
    none.tracker.play();
    expect(none.saves).toEqual([]);

    const negative = setup();
    negative.tracker.seek(-1);
    negative.tracker.play();
    expect(negative.saves).toEqual([]);
  });

  it("saves and clears every timer on dispose", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.progress(11);
    tracker.seek(42);
    tracker.dispose();
    expect(saves).toEqual([0, 42]);
    expect(clock.pendingTimers).toBe(0);
  });

  it("does not save on dispose before play", () => {
    const { saves, tracker } = setup();
    tracker.progress(5);
    tracker.dispose();
    expect(saves).toEqual([]);
  });

  it("restarts the interval on each play", () => {
    const { clock, saves, tracker } = setup();
    tracker.play();
    tracker.progress(5);
    clock.advance(30_000);
    tracker.play();
    clock.advance(30_000);
    expect(saves).toEqual([0]);
    clock.advance(30_000);
    expect(saves).toEqual([0, 5]);
  });

  it("accepts custom rules", () => {
    const { clock, saves, tracker } = setup(100, {
      intervalMs: 1000,
      startThresholdSec: 2,
      deferredDelayMs: 10,
      thresholdDelayMs: 1,
    });
    tracker.play();
    tracker.progress(3);
    clock.advance(1);
    expect(saves).toEqual([0, 3]);
    tracker.progress(5);
    clock.advance(999);
    expect(saves).toEqual([0, 3, 5]);
  });
});
