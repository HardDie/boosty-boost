import { browser } from "wxt/browser";

/** A minimal async key-value store; values must be JSON-serializable. */
export interface KeyValueStore {
  /** Returns the stored value, or `undefined` when the key is missing. */
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

/** The part of `chrome.storage.StorageArea` the store needs. */
export interface StorageAreaLike {
  get(keys: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string): Promise<void>;
}

/**
 * A store backed by `chrome.storage.local` (this device only).
 * The storage area is resolved on first use, never at module load.
 */
export function createChromeLocalStore(
  getArea: () => StorageAreaLike = () => browser.storage.local,
): KeyValueStore {
  return {
    async get(key) {
      const items = await getArea().get(key);
      return items[key];
    },
    async set(key, value) {
      await getArea().set({ [key]: value });
    },
    async remove(key) {
      await getArea().remove(key);
    },
  };
}

/** An in-memory store with a JSON round trip, for tests. */
export interface MemoryStore extends KeyValueStore {
  /** A copy of everything stored. */
  snapshot(): Record<string, unknown>;
}

export function createMemoryStore(initial: Record<string, unknown> = {}): MemoryStore {
  const data = new Map<string, string>();
  const put = (key: string, value: unknown): void => {
    if (value === undefined) {
      data.delete(key);
      return;
    }
    data.set(key, JSON.stringify(value));
  };
  for (const [key, value] of Object.entries(initial)) {
    put(key, value);
  }
  return {
    get(key) {
      const raw = data.get(key);
      return Promise.resolve(raw === undefined ? undefined : (JSON.parse(raw) as unknown));
    },
    set(key, value) {
      put(key, value);
      return Promise.resolve();
    },
    remove(key) {
      data.delete(key);
      return Promise.resolve();
    },
    snapshot() {
      const out: Record<string, unknown> = {};
      for (const [key, raw] of data) {
        out[key] = JSON.parse(raw) as unknown;
      }
      return out;
    },
  };
}
