import * as v from "valibot";

import { type Clock, systemClock } from "./clock";
import type { KeyValueStore } from "./kv-store";

/** Storage key of the watch position map. */
export const POSITIONS_KEY = "watchPositions";

/** Version of the stored position map; bump it with a migration. */
export const POSITIONS_SCHEMA_VERSION = 1;

/** Positions below this many seconds are not saved. */
export const MIN_SAVE_POSITION_S = 5;

/** A video with less than this many seconds left counts as finished. */
export const FINISHED_REMAINING_S = 30;

/** A video with less than this share left counts as finished. */
export const FINISHED_REMAINING_RATIO = 0.05;

/** At most this many videos are remembered; the oldest go first. */
export const DEFAULT_MAX_ENTRIES = 500;

/** Throttled saves happen at most once per this many milliseconds. */
export const DEFAULT_SAVE_INTERVAL_MS = 5000;

export interface WatchPosition {
  /** Seconds from the start. */
  position: number;
  /** Video length in seconds. */
  duration: number;
  /** When it was saved, in ms since the Unix epoch. */
  updatedAt: number;
}

const nonNegative = v.pipe(v.number(), v.finite(), v.minValue(0));

const positionSchema = v.object({
  position: nonNegative,
  duration: v.pipe(v.number(), v.finite(), v.gtValue(0)),
  updatedAt: nonNegative,
});

const storedMapSchema = v.object({
  schemaVersion: v.number(),
  entries: v.record(v.string(), v.unknown()),
});

interface StoredPositions {
  schemaVersion: number;
  entries: Record<string, WatchPosition>;
}

/**
 * Turns any stored value into a valid position map.
 * Invalid entries are dropped one by one; an invalid map gives an empty one.
 */
export function parsePositions(raw: unknown): Record<string, WatchPosition> {
  const map = v.safeParse(storedMapSchema, raw);
  const out: Record<string, WatchPosition> = {};
  if (!map.success) {
    return out;
  }
  for (const [id, value] of Object.entries(map.output.entries)) {
    const entry = v.safeParse(positionSchema, value);
    if (id !== "" && entry.success) {
      out[id] = entry.output;
    }
  }
  return out;
}

/** What to do with a reported position. */
export type SaveDecision = "skip" | "save" | "clear";

/**
 * Decides whether a position is worth keeping.
 * 1. Unknown duration or bad numbers: skip.
 * 2. Less than 30 s or 5% left: clear (finished).
 * 3. Under 5 s: skip.
 */
export function decideSave(position: number, duration: number): SaveDecision {
  if (!Number.isFinite(position) || !Number.isFinite(duration) || position < 0 || duration <= 0) {
    return "skip";
  }
  const remaining = duration - position;
  if (remaining < FINISHED_REMAINING_S || remaining < duration * FINISHED_REMAINING_RATIO) {
    return "clear";
  }
  if (position < MIN_SAVE_POSITION_S) {
    return "skip";
  }
  return "save";
}

/** Keeps the newest `max` entries by `updatedAt`. */
export function evictOldest(
  entries: Record<string, WatchPosition>,
  max: number,
): Record<string, WatchPosition> {
  const list = Object.entries(entries);
  if (list.length <= max) {
    return entries;
  }
  list.sort(([, a], [, b]) => b.updatedAt - a.updatedAt);
  return Object.fromEntries(list.slice(0, Math.max(0, max)));
}

export interface PositionStoreOptions {
  store: KeyValueStore;
  clock?: Pick<Clock, "now">;
  maxEntries?: number;
}

export interface PositionStore {
  /** The saved entry, or `undefined`. Never rejects. */
  get(videoId: string): Promise<WatchPosition | undefined>;
  /** Where to start playback: the saved position, or 0. Never rejects. */
  getResumePosition(videoId: string): Promise<number>;
  /** Saves, clears or skips at once, by `decideSave`. */
  save(videoId: string, position: number, duration: number): Promise<SaveDecision>;
  clear(videoId: string): Promise<void>;
}

export function createPositionStore(options: PositionStoreOptions): PositionStore {
  const { store } = options;
  const clock = options.clock ?? systemClock;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;

  const read = async (): Promise<Record<string, WatchPosition>> =>
    parsePositions(await store.get(POSITIONS_KEY));

  const write = async (entries: Record<string, WatchPosition>): Promise<void> => {
    const stored: StoredPositions = { schemaVersion: POSITIONS_SCHEMA_VERSION, entries };
    await store.set(POSITIONS_KEY, stored);
  };

  const get = async (videoId: string): Promise<WatchPosition | undefined> => {
    try {
      return (await read())[videoId];
    } catch {
      return undefined;
    }
  };

  const clear = async (videoId: string): Promise<void> => {
    const entries = await read();
    if (!(videoId in entries)) {
      return;
    }
    await write(Object.fromEntries(Object.entries(entries).filter(([id]) => id !== videoId)));
  };

  return {
    get,
    async getResumePosition(videoId) {
      const entry = await get(videoId);
      if (entry === undefined || decideSave(entry.position, entry.duration) !== "save") {
        return 0;
      }
      return entry.position;
    },
    async save(videoId, position, duration) {
      const decision = videoId === "" ? "skip" : decideSave(position, duration);
      if (decision === "clear") {
        await clear(videoId);
      } else if (decision === "save") {
        const entries = await read();
        entries[videoId] = { position, duration, updatedAt: clock.now() };
        await write(evictOldest(entries, maxEntries));
      }
      return decision;
    },
    clear,
  };
}

export interface PositionSaverOptions {
  positions: PositionStore;
  videoId: string;
  clock?: Clock;
  intervalMs?: number;
  /** Called when a write fails; playback goes on. */
  onError?: (error: unknown) => void;
}

export interface PositionSaver {
  /** Reports the current time; saves at most once per interval. */
  update(position: number, duration: number): void;
  /** Saves the latest reported time now (pause, unload). Never rejects. */
  flush(): Promise<void>;
  /** Cancels the pending timer; later updates are ignored. */
  dispose(): void;
}

/** Throttles position saves for one video. */
export function createPositionSaver(options: PositionSaverOptions): PositionSaver {
  const { positions, videoId } = options;
  const clock = options.clock ?? systemClock;
  const intervalMs = options.intervalMs ?? DEFAULT_SAVE_INTERVAL_MS;
  const onError = options.onError ?? ((): void => undefined);

  let pending: { position: number; duration: number } | undefined;
  let lastWriteAt = Number.NEGATIVE_INFINITY;
  let timer: unknown;
  let hasTimer = false;
  let disposed = false;
  let chain: Promise<void> = Promise.resolve();

  const cancelTimer = (): void => {
    if (hasTimer) {
      clock.clearTimeout(timer);
      hasTimer = false;
    }
  };

  const writePending = (): Promise<void> => {
    const sample = pending;
    pending = undefined;
    if (sample === undefined) {
      return chain;
    }
    lastWriteAt = clock.now();
    chain = chain.then(async () => {
      try {
        await positions.save(videoId, sample.position, sample.duration);
      } catch (error) {
        onError(error);
      }
    });
    return chain;
  };

  return {
    update(position, duration) {
      if (disposed) {
        return;
      }
      pending = { position, duration };
      const wait = lastWriteAt + intervalMs - clock.now();
      if (wait <= 0) {
        cancelTimer();
        void writePending();
        return;
      }
      if (!hasTimer) {
        hasTimer = true;
        timer = clock.setTimeout(() => {
          hasTimer = false;
          void writePending();
        }, wait);
      }
    },
    flush() {
      cancelTimer();
      return writePending();
    },
    dispose() {
      disposed = true;
      cancelTimer();
      pending = undefined;
    },
  };
}
