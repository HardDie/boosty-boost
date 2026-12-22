import { describe, expect, it } from "vitest";

import {
  bufferLevel,
  COMFORT_BUFFER_SEC,
  ewma,
  GREEN_ENTER_RATIO,
  GREEN_EXIT_RATIO,
  HEALTH_LABELS,
  type HealthLevel,
  type HealthSample,
  type HealthState,
  INITIAL_HEALTH,
  NEAR_RATIO,
  RED_ENTER_RATIO,
  RED_EXIT_RATIO,
  speedLevel,
  UPGRADE_SAMPLES,
  updateHealth,
} from "./health";

const BITRATE = 2_000_000;

function sample(ratio: number, bufferedAhead = 30): HealthSample {
  return { estimatedBandwidth: ratio * BITRATE, streamBandwidth: BITRATE, bufferedAhead };
}

/** A shown level with a smoothed speed of `ratio` times the bitrate. */
function from(level: HealthLevel, ratio: number): HealthState {
  return { ...INITIAL_HEALTH, level, speed: ratio * BITRATE };
}

function run(samples: readonly HealthSample[], from: HealthState = INITIAL_HEALTH): HealthLevel[] {
  const levels: HealthLevel[] = [];
  let state = from;
  for (const next of samples) {
    state = updateHealth(state, next);
    levels.push(state.level);
  }
  return levels;
}

describe("ewma", () => {
  it("starts at the first sample and then moves by alpha", () => {
    expect(ewma(Number.NaN, 10)).toBe(10);
    expect(ewma(10, 20, 0.5)).toBe(15);
  });

  it("ignores unknown samples", () => {
    expect(ewma(10, Number.NaN)).toBe(10);
  });
});

describe("speedLevel", () => {
  it("uses higher bars to enter than to stay", () => {
    expect(speedLevel(GREEN_ENTER_RATIO, "yellow")).toBe("green");
    expect(speedLevel(GREEN_EXIT_RATIO, "yellow")).toBe("yellow");
    expect(speedLevel(GREEN_EXIT_RATIO, "green")).toBe("green");
    expect(speedLevel(GREEN_EXIT_RATIO - 0.01, "green")).toBe("yellow");
    expect(speedLevel(RED_ENTER_RATIO - 0.01, "yellow")).toBe("red");
    expect(speedLevel(RED_ENTER_RATIO, "yellow")).toBe("yellow");
    expect(speedLevel(RED_ENTER_RATIO, "red")).toBe("red");
    expect(speedLevel(RED_EXIT_RATIO, "red")).toBe("yellow");
  });
});

describe("bufferLevel", () => {
  it("counts only a shrinking buffer", () => {
    expect(bufferLevel(1, undefined)).toBe("green");
    expect(bufferLevel(1, 1)).toBe("green");
    expect(bufferLevel(2, 1)).toBe("green");
    expect(bufferLevel(4, 5)).toBe("red");
    expect(bufferLevel(10, 11)).toBe("yellow");
    expect(bufferLevel(20, 21)).toBe("green");
  });
});

describe("updateHealth", () => {
  it("stays unknown without a speed or a bitrate", () => {
    const noBitrate = { estimatedBandwidth: 1e6, streamBandwidth: Number.NaN, bufferedAhead: 3 };
    const noSpeed = { estimatedBandwidth: Number.NaN, streamBandwidth: 1e6, bufferedAhead: 3 };
    expect(run([noBitrate])).toEqual(["unknown"]);
    expect(run([noSpeed])).toEqual(["unknown"]);
  });

  it("waits for the first known level and shows the worst of the wait", () => {
    expect(run([sample(3), sample(3), sample(3)])).toEqual(["unknown", "unknown", "green"]);
    // Smoothed ratios 0.5, 1.25, 1.78: red, yellow, green.
    expect(run([sample(0.5, 10), sample(3, 10), sample(3, 10)])).toEqual([
      "unknown",
      "unknown",
      "red",
    ]);
  });

  it("falls at once and rises only after a steady run", () => {
    const levels = run(
      [
        sample(0, 10), // smoothed 1.12: under the green exit bar
        sample(0, 10), // smoothed 0.78: slower than playback
        ...Array.from({ length: 12 }, () => sample(4, 10)),
      ],
      from("green", 1.6),
    );
    expect(levels.slice(0, 2)).toEqual(["yellow", "red"]);
    expect(levels.slice(2, 1 + UPGRADE_SAMPLES)).toEqual(
      Array.from({ length: UPGRADE_SAMPLES - 1 }, () => "red"),
    );
    expect(levels[1 + UPGRADE_SAMPLES]).toBe("green");
    expect(levels.at(-1)).toBe("green");
  });

  it("does not flicker around a threshold", () => {
    const wobble = Array.from({ length: 20 }, (_, i) =>
      sample(i % 2 === 0 ? GREEN_ENTER_RATIO + 0.05 : GREEN_ENTER_RATIO - 0.1),
    );
    const levels = run(wobble, from("green", 3));
    expect(new Set(levels)).toEqual(new Set(["green"]));
  });

  it("keeps the worst level seen while it waits", () => {
    let state = updateHealth(from("red", 1.2), sample(1.2, 10));
    expect(state).toMatchObject({ level: "red", pending: "yellow", pendingCount: 1 });
    state = updateHealth({ ...state, speed: 3 * BITRATE }, sample(3, 10));
    expect(state).toMatchObject({ level: "red", pending: "yellow", pendingCount: 2 });
    state = updateHealth(state, sample(3, 10));
    expect(state).toMatchObject({ level: "yellow", pending: undefined, pendingCount: 0 });
  });

  it("turns red when a small buffer drains, whatever the speed", () => {
    const levels = run([sample(3, 8), sample(3, 6), sample(3, 4)], from("green", 3));
    expect(levels).toEqual(["green", "yellow", "red"]);
  });

  it("softens a near miss while the buffer is comfortable", () => {
    const near = from("yellow", NEAR_RATIO);
    expect(run([sample(NEAR_RATIO, COMFORT_BUFFER_SEC)], near)).toEqual(["yellow"]);
    const below = from("yellow", NEAR_RATIO - 0.01);
    expect(run([sample(NEAR_RATIO - 0.01, COMFORT_BUFFER_SEC)], below)).toEqual(["red"]);
    expect(run([sample(NEAR_RATIO, COMFORT_BUFFER_SEC - 1)], near)).toEqual(["red"]);
  });

  it("treats a bad buffer value as empty", () => {
    const state = updateHealth(INITIAL_HEALTH, { ...sample(3), bufferedAhead: Number.NaN });
    expect(state.lastAhead).toBe(0);
  });

  it("has a label with text for every level", () => {
    for (const label of Object.values(HEALTH_LABELS)) {
      expect(label.icon).not.toBe("");
      expect(label.text).not.toBe("");
    }
    expect(HEALTH_LABELS.red.hint).toBe(
      "Slower than playback: lower the quality or pause to buffer",
    );
  });
});
