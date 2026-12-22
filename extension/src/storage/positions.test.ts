import { describe, expect, it, vi } from "vitest";

import { createMemoryStore, type KeyValueStore } from "./kv-store";
import {
  createPositionSaver,
  createPositionStore,
  decideSave,
  DEFAULT_MAX_ENTRIES,
  evictOldest,
  parsePositions,
  type PositionStore,
  POSITIONS_KEY,
  POSITIONS_SCHEMA_VERSION,
  type WatchPosition,
} from "./positions";
import { FakeClock } from "./test-clock";

const HOUR = 3600;

function entry(position: number, updatedAt: number, duration = HOUR): WatchPosition {
  return { position, duration, updatedAt };
}

/** Lets queued promise callbacks run. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

describe("decideSave", () => {
  it.each<[number, number, string]>([
    [Number.NaN, HOUR, "skip"],
    [10, Number.NaN, "skip"],
    [10, Number.POSITIVE_INFINITY, "skip"],
    [10, 0, "skip"],
    [-1, HOUR, "skip"],
    [0, HOUR, "skip"],
    [4.99, HOUR, "skip"],
    [5, HOUR, "save"],
    [600, HOUR, "save"],
    // 5% of an hour is 180 s, more than 30 s.
    [HOUR - 181, HOUR, "save"],
    [HOUR - 179, HOUR, "clear"],
    // For a 5-minute video 30 s is more than 5%.
    [269, 300, "save"],
    [271, 300, "clear"],
    [300, 300, "clear"],
    [400, 300, "clear"],
    // A short video with under 30 s total is always finished.
    [10, 20, "clear"],
    [0, 20, "clear"],
  ])("position %d of %d -> %s", (position, duration, expected) => {
    expect(decideSave(position, duration)).toBe(expected);
  });
});

describe("parsePositions", () => {
  it.each([
    undefined,
    null,
    "x",
    [],
    {},
    { entries: {} },
    { schemaVersion: 1 },
    { schemaVersion: 1, entries: [] },
  ])("gives an empty map for %j", (raw) => {
    expect(parsePositions(raw)).toEqual({});
  });

  it("keeps valid entries and drops invalid ones", () => {
    const raw = {
      schemaVersion: 1,
      entries: {
        good: entry(10, 5),
        "": entry(10, 5),
        neg: { position: -1, duration: 10, updatedAt: 1 },
        noDuration: { position: 10, duration: 0, updatedAt: 1 },
        badTime: { position: 10, duration: 100, updatedAt: "now" },
        missing: { position: 10 },
        nan: { position: Number.NaN, duration: 100, updatedAt: 1 },
        scalar: 7,
      },
    };
    expect(parsePositions(raw)).toEqual({ good: entry(10, 5) });
  });

  it("strips unknown fields", () => {
    const raw = { schemaVersion: 1, entries: { a: { ...entry(10, 5), extra: true } } };
    expect(parsePositions(raw)).toEqual({ a: entry(10, 5) });
  });
});

describe("evictOldest", () => {
  it("returns the same map when within the cap", () => {
    const entries = { a: entry(10, 1) };
    expect(evictOldest(entries, 1)).toBe(entries);
  });

  it("keeps the newest entries", () => {
    const entries = { a: entry(10, 3), b: entry(10, 1), c: entry(10, 2), d: entry(10, 4) };
    expect(Object.keys(evictOldest(entries, 2)).sort()).toEqual(["a", "d"]);
  });

  it("handles a zero or negative cap", () => {
    expect(evictOldest({ a: entry(10, 1) }, 0)).toEqual({});
    expect(evictOldest({ a: entry(10, 1) }, -1)).toEqual({});
  });
});

describe("createPositionStore", () => {
  function setup(maxEntries?: number): {
    kv: ReturnType<typeof createMemoryStore>;
    clock: FakeClock;
    positions: PositionStore;
  } {
    const kv = createMemoryStore();
    const clock = new FakeClock(1000);
    const positions = createPositionStore(
      maxEntries === undefined ? { store: kv, clock } : { store: kv, clock, maxEntries },
    );
    return { kv, clock, positions };
  }

  it("uses a cap of 500 by default", () => {
    expect(DEFAULT_MAX_ENTRIES).toBe(500);
  });

  it("saves and reads a position with a timestamp", async () => {
    const { kv, positions } = setup();
    expect(await positions.save("v1", 120, HOUR)).toBe("save");
    expect(await positions.get("v1")).toEqual(entry(120, 1000));
    expect(await positions.getResumePosition("v1")).toBe(120);
    expect(kv.snapshot()[POSITIONS_KEY]).toEqual({
      schemaVersion: POSITIONS_SCHEMA_VERSION,
      entries: { v1: entry(120, 1000) },
    });
  });

  it("resumes from 0 for an unknown video", async () => {
    const { positions } = setup();
    expect(await positions.get("nope")).toBeUndefined();
    expect(await positions.getResumePosition("nope")).toBe(0);
  });

  it("skips positions under 5 s and keeps the old entry", async () => {
    const { positions } = setup();
    await positions.save("v1", 120, HOUR);
    expect(await positions.save("v1", 2, HOUR)).toBe("skip");
    expect(await positions.getResumePosition("v1")).toBe(120);
  });

  it("skips an empty video id", async () => {
    const { kv, positions } = setup();
    expect(await positions.save("", 120, HOUR)).toBe("skip");
    expect(kv.snapshot()).toEqual({});
  });

  it("clears the entry when the video is finished", async () => {
    const { positions } = setup();
    await positions.save("v1", 120, HOUR);
    await positions.save("v2", 120, HOUR);
    expect(await positions.save("v1", HOUR - 10, HOUR)).toBe("clear");
    expect(await positions.get("v1")).toBeUndefined();
    expect(await positions.get("v2")).toBeDefined();
    expect(await positions.getResumePosition("v1")).toBe(0);
  });

  it("does not write when clearing a missing entry", async () => {
    const { kv, positions } = setup();
    await positions.clear("none");
    expect(kv.snapshot()).toEqual({});
  });

  it("resumes from 0 for a stored entry that counts as finished", async () => {
    const kv = createMemoryStore({
      [POSITIONS_KEY]: { schemaVersion: 1, entries: { v1: entry(HOUR - 5, 1), v2: entry(1, 1) } },
    });
    const positions = createPositionStore({ store: kv });
    expect(await positions.getResumePosition("v1")).toBe(0);
    expect(await positions.getResumePosition("v2")).toBe(0);
  });

  it("evicts the oldest entries beyond the cap", async () => {
    const { clock, positions } = setup(2);
    await positions.save("a", 10, HOUR);
    clock.advance(1);
    await positions.save("b", 10, HOUR);
    clock.advance(1);
    await positions.save("a", 20, HOUR);
    clock.advance(1);
    await positions.save("c", 10, HOUR);
    expect(await positions.get("b")).toBeUndefined();
    expect(await positions.get("a")).toEqual(entry(20, 1002));
    expect(await positions.get("c")).toEqual(entry(10, 1003));
  });

  it("uses the system clock by default", async () => {
    vi.spyOn(Date, "now").mockReturnValue(4242);
    const positions = createPositionStore({ store: createMemoryStore() });
    await positions.save("v", 10, HOUR);
    expect(await positions.get("v")).toEqual(entry(10, 4242));
  });

  it("never rejects on reads when storage fails", async () => {
    const broken: KeyValueStore = {
      get: () => Promise.reject(new Error("read")),
      set: () => Promise.reject(new Error("write")),
      remove: () => Promise.reject(new Error("remove")),
    };
    const positions = createPositionStore({ store: broken });
    expect(await positions.get("v")).toBeUndefined();
    expect(await positions.getResumePosition("v")).toBe(0);
    await expect(positions.save("v", 10, HOUR)).rejects.toThrow("read");
  });

  it("reports write failures from save", async () => {
    const kv = createMemoryStore();
    const failing: KeyValueStore = {
      get: (key) => kv.get(key),
      set: () => Promise.reject(new Error("write")),
      remove: (key) => kv.remove(key),
    };
    await expect(createPositionStore({ store: failing }).save("v", 10, HOUR)).rejects.toThrow(
      "write",
    );
  });
});

describe("createPositionSaver", () => {
  function setup(options: { failing?: boolean } = {}): {
    clock: FakeClock;
    save: ReturnType<typeof vi.fn<PositionStore["save"]>>;
    onError: ReturnType<typeof vi.fn<(error: unknown) => void>>;
    saver: ReturnType<typeof createPositionSaver>;
  } {
    const clock = new FakeClock(0);
    const save = vi.fn<PositionStore["save"]>(() =>
      options.failing === true ? Promise.reject(new Error("boom")) : Promise.resolve("save"),
    );
    const positions: PositionStore = {
      save,
      get: () => Promise.resolve(undefined),
      getResumePosition: () => Promise.resolve(0),
      clear: () => Promise.resolve(),
    };
    const onError = vi.fn<(error: unknown) => void>();
    const saver = createPositionSaver({ positions, videoId: "vid", clock, onError });
    return { clock, save, onError, saver };
  }

  it("writes the first update at once", async () => {
    const { save, saver } = setup();
    saver.update(10, HOUR);
    await settle();
    expect(save).toHaveBeenCalledExactlyOnceWith("vid", 10, HOUR);
  });

  it("writes at most once per 5 s, with the latest value", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(1000);
    saver.update(11, HOUR);
    clock.advance(1000);
    saver.update(12, HOUR);
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(clock.pendingTimers).toBe(1);
    clock.advance(2999);
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("vid", 12, HOUR);
  });

  it("writes at once again after a quiet interval", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(6000);
    saver.update(16, HOUR);
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(clock.pendingTimers).toBe(0);
  });

  it("does not fire the timer when nothing is pending", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(5000);
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush writes the pending value now and cancels the timer", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(100);
    saver.update(11, HOUR);
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith("vid", 11, HOUR);
    expect(clock.pendingTimers).toBe(0);
  });

  it("flush with nothing pending waits for earlier writes and writes nothing", async () => {
    const { save, saver } = setup();
    await saver.flush();
    expect(save).not.toHaveBeenCalled();
    saver.update(10, HOUR);
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("restarts the interval after a flush", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(4000);
    saver.update(14, HOUR);
    await saver.flush();
    clock.advance(1000);
    saver.update(15, HOUR);
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    clock.advance(4000);
    await settle();
    expect(save).toHaveBeenCalledTimes(3);
  });

  it("runs writes one after another", async () => {
    const clock = new FakeClock(0);
    const order: string[] = [];
    let release: () => void = () => undefined;
    const positions: PositionStore = {
      save: vi.fn<PositionStore["save"]>(async (_id, position) => {
        order.push(`start ${String(position)}`);
        if (position === 10) {
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        order.push(`end ${String(position)}`);
        return "save";
      }),
      get: () => Promise.resolve(undefined),
      getResumePosition: () => Promise.resolve(0),
      clear: () => Promise.resolve(),
    };
    const saver = createPositionSaver({ positions, videoId: "v", clock, intervalMs: 10 });
    saver.update(10, HOUR);
    clock.advance(20);
    saver.update(20, HOUR);
    const flushed = saver.flush();
    await settle();
    expect(order).toEqual(["start 10"]);
    release();
    await flushed;
    expect(order).toEqual(["start 10", "end 10", "start 20", "end 20"]);
  });

  it("reports write errors and keeps working", async () => {
    const { clock, save, onError, saver } = setup({ failing: true });
    saver.update(10, HOUR);
    await saver.flush();
    expect(onError).toHaveBeenCalledOnce();
    clock.advance(5000);
    saver.update(20, HOUR);
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(2);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it("swallows errors without an onError callback", async () => {
    const positions: PositionStore = {
      save: () => Promise.reject(new Error("boom")),
      get: () => Promise.resolve(undefined),
      getResumePosition: () => Promise.resolve(0),
      clear: () => Promise.resolve(),
    };
    const saver = createPositionSaver({ positions, videoId: "v", clock: new FakeClock() });
    saver.update(10, HOUR);
    await expect(saver.flush()).resolves.toBeUndefined();
  });

  it("dispose drops the pending value and ignores later updates", async () => {
    const { clock, save, saver } = setup();
    saver.update(10, HOUR);
    clock.advance(100);
    saver.update(11, HOUR);
    saver.dispose();
    expect(clock.pendingTimers).toBe(0);
    saver.update(12, HOUR);
    clock.advance(10_000);
    await saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
    saver.dispose();
  });

  it("uses the system clock and a 5 s interval by default", async () => {
    vi.useFakeTimers({ now: 0 });
    try {
      const save = vi.fn<PositionStore["save"]>(() => Promise.resolve("save"));
      const positions: PositionStore = {
        save,
        get: () => Promise.resolve(undefined),
        getResumePosition: () => Promise.resolve(0),
        clear: () => Promise.resolve(),
      };
      const saver = createPositionSaver({ positions, videoId: "v" });
      saver.update(10, HOUR);
      vi.advanceTimersByTime(1000);
      saver.update(11, HOUR);
      vi.advanceTimersByTime(3999);
      await settle();
      expect(save).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      await settle();
      expect(save).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("works end to end with the real position store", async () => {
    const clock = new FakeClock(0);
    const positions = createPositionStore({ store: createMemoryStore(), clock });
    const saver = createPositionSaver({ positions, videoId: "v", clock });
    saver.update(3, HOUR);
    clock.advance(5000);
    saver.update(60, HOUR);
    await saver.flush();
    expect(await positions.getResumePosition("v")).toBe(60);
    clock.advance(5000);
    saver.update(HOUR - 1, HOUR);
    await saver.flush();
    expect(await positions.getResumePosition("v")).toBe(0);
  });
});
