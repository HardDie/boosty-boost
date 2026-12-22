import { type Clock, systemClock } from "../storage/clock";
import type { Settings } from "../storage/settings";
import type { PageHandle } from "./controller";
import type { Unsubscribe } from "./types";

/** What the content script needs from the extension runtime; see `chrome-runtime.ts`. */
export interface ContentRuntime {
  /** False once the extension was disabled, removed or reloaded. Never throws. */
  isContextValid(): boolean;
  /** Stored settings; defaults on error. Never rejects. */
  loadSettings(): Promise<Settings>;
  /** Calls `listener` with the new settings after each change. */
  onSettingsChange(listener: (settings: Settings) => void): Unsubscribe;
  /** Opens a port to the background; `onDisconnect` runs once when it closes. */
  connect(onDisconnect: () => void): Unsubscribe;
}

/** Options of {@link startContentLifecycle}. */
export interface LifecycleOptions {
  readonly runtime: ContentRuntime;
  /** Starts the page integration; `settings()` gives the latest settings. */
  readonly start: (settings: () => Settings) => PageHandle;
  /** Timers for the context poll; injected for tests. */
  readonly clock?: Pick<Clock, "setTimeout" | "clearTimeout">;
  /** Context poll period in ms. */
  readonly pollMs?: number;
}

/** Handle of the content script lifecycle. */
export interface ContentLifecycle {
  /** Resolves once the stored settings were applied. */
  readonly ready: Promise<void>;
  /** True while our players are on the page. */
  isRunning(): boolean;
  /** True after {@link ContentLifecycle.teardown}; nothing runs any more. */
  isTornDown(): boolean;
  /** Restores every original player and stops for good. Safe to call twice. */
  teardown: Unsubscribe;
}

/** Default context poll period. Reading `runtime.id` is cheap. */
export const CONTEXT_POLL_MS = 1000;

/**
 * Runs the page integration only while `enabled` is true.
 * Off stops the detector and restores every original player; on mounts again.
 * A lost extension context (disabled, removed, reloaded) tears everything down.
 * Detection: port disconnect, a failed check before each action, and a poll.
 */
export function startContentLifecycle(options: LifecycleOptions): ContentLifecycle {
  const { runtime } = options;
  const clock = options.clock ?? systemClock;
  const pollMs = options.pollMs ?? CONTEXT_POLL_MS;

  let settings: Settings | undefined;
  let page: PageHandle | undefined;
  let dead = false;
  let changed = false;
  let timer: unknown;
  const unsubscribes: Unsubscribe[] = [];

  const stopPage = (): void => {
    const current = page;
    page = undefined;
    current?.stop();
  };

  const release = (): void => {
    if (timer !== undefined) {
      clock.clearTimeout(timer);
      timer = undefined;
    }
    for (const unsubscribe of unsubscribes.splice(0)) {
      // An invalidated context may throw; the page must not see it.
      try {
        unsubscribe();
      } catch {
        // Nothing left to clean up.
      }
    }
  };

  const teardown = (): void => {
    if (dead) {
      return;
    }
    dead = true;
    stopPage();
    release();
  };

  /** True when the context is alive; tears down otherwise. */
  const alive = (): boolean => {
    if (dead) {
      return false;
    }
    if (!runtime.isContextValid()) {
      teardown();
      return false;
    }
    return true;
  };

  const apply = (next: Settings): void => {
    settings = next;
    if (!alive()) {
      return;
    }
    if (next.enabled && page === undefined) {
      page = options.start(() => settings ?? next);
    } else if (!next.enabled) {
      stopPage();
    }
  };

  const poll = (): void => {
    timer = undefined;
    if (alive()) {
      timer = clock.setTimeout(poll, pollMs);
    }
  };

  if (!alive()) {
    return {
      ready: Promise.resolve(),
      isRunning: () => false,
      isTornDown: () => true,
      teardown,
    };
  }

  unsubscribes.push(
    runtime.onSettingsChange((next) => {
      changed = true;
      apply(next);
    }),
    // The port also closes when the idle worker stops; the check tells them apart.
    runtime.connect(() => {
      alive();
    }),
  );
  const isTornDown = (): boolean => dead;
  if (isTornDown()) {
    // The port closed while connecting: drop what was just added.
    release();
  } else {
    timer = clock.setTimeout(poll, pollMs);
  }

  const ready = runtime.loadSettings().then((loaded) => {
    // A change event that came first is newer than this read.
    if (!changed) {
      apply(loaded);
    }
  });

  return {
    ready,
    isRunning: () => page !== undefined,
    isTornDown,
    teardown,
  };
}
