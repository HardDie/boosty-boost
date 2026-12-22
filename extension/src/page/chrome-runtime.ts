// Thin adapter from `chrome.*` to the content script lifecycle.
// Every call is guarded: an invalidated context throws on most APIs.
import { CONTENT_PORT_NAME } from "../shared/commands";
import type { StorageAreaLike } from "../storage/kv-store";
import { createChromeLocalStore } from "../storage/kv-store";
import {
  createSettingsStore,
  DEFAULT_SETTINGS,
  type Settings,
  settingsFromChange,
  type StorageChangeLike,
} from "../storage/settings";
import type { ContentRuntime } from "./lifecycle";
import type { Unsubscribe } from "./types";

type ChangeListener = (
  changes: Readonly<Record<string, StorageChangeLike | undefined>>,
  areaName: string,
) => void;

/** A `chrome.events.Event`-like object. */
interface EventLike<T> {
  addListener(callback: T): void;
  removeListener(callback: T): void;
}

/** The part of `chrome.runtime.Port` the lifecycle uses. */
export interface PortLike {
  readonly onDisconnect: EventLike<() => void>;
  disconnect(): void;
}

/** The parts of `chrome.*` (WXT `browser`) a content script uses. */
export interface ChromeContentApi {
  readonly runtime?:
    | {
        readonly id?: string | undefined;
        readonly lastError?: unknown;
        connect(connectInfo: { name: string }): PortLike;
      }
    | undefined;
  readonly storage?:
    | {
        readonly local: StorageAreaLike;
        readonly onChanged: EventLike<ChangeListener>;
      }
    | undefined;
}

/** Runs `action`; returns `fallback` when it throws. */
function guard<T>(action: () => T, fallback: T): T {
  try {
    return action();
  } catch {
    return fallback;
  }
}

const noop: Unsubscribe = () => undefined;

/** Builds a {@link ContentRuntime} on top of `api`; properties are read on each call. */
export function createChromeContentRuntime(api: ChromeContentApi): ContentRuntime {
  const isContextValid = (): boolean =>
    guard(() => typeof api.runtime?.id === "string" && api.runtime.id !== "", false);

  const settings = createSettingsStore(
    createChromeLocalStore(() => {
      const storage = api.storage;
      if (storage === undefined) {
        throw new Error("storage unavailable");
      }
      return storage.local;
    }),
  );

  return {
    isContextValid,
    loadSettings: (): Promise<Settings> =>
      // `load()` already turns storage errors into the defaults.
      guard(() => settings.load(), Promise.resolve({ ...DEFAULT_SETTINGS })),
    onSettingsChange: (listener) => {
      const onChanged: ChangeListener = (changes, areaName) => {
        if (areaName !== "local") {
          return;
        }
        const next = settingsFromChange(changes);
        if (next !== undefined) {
          listener(next);
        }
      };
      const added = guard(() => {
        api.storage?.onChanged.addListener(onChanged);
        return api.storage !== undefined;
      }, false);
      if (!added) {
        return noop;
      }
      return () => {
        guard(() => {
          api.storage?.onChanged.removeListener(onChanged);
        }, undefined);
      };
    },
    connect: (onDisconnect) => {
      let closed = false;
      const handle = (): void => {
        if (closed) {
          return;
        }
        closed = true;
        // Reading lastError keeps Chrome from logging it as unchecked.
        guard(() => api.runtime?.lastError, undefined);
        onDisconnect();
      };
      const port = guard(() => api.runtime?.connect({ name: CONTENT_PORT_NAME }), undefined);
      if (port === undefined) {
        handle();
        return noop;
      }
      guard(() => {
        port.onDisconnect.addListener(handle);
      }, undefined);
      return () => {
        closed = true;
        guard(() => {
          port.onDisconnect.removeListener(handle);
          port.disconnect();
        }, undefined);
      };
    },
  };
}
