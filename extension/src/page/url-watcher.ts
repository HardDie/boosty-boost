import type { Unsubscribe } from "./types";

type Listener = () => void;

interface ListenerTarget {
  addEventListener(type: string, listener: Listener): void;
  removeEventListener(type: string, listener: Listener): void;
}

/** The parts of `window` the URL watcher uses; `window` fits. */
export interface UrlWatchTarget extends ListenerTarget {
  readonly location: { readonly href: string };
  readonly history: Pick<History, "pushState" | "replaceState">;
  /** Navigation API (Chrome); its events reach content scripts too. */
  readonly navigation?: ListenerTarget | undefined;
}

/** Puts back the own property we shadowed, or removes our own one. */
function unwrap(
  history: object,
  key: "pushState" | "replaceState",
  own: PropertyDescriptor | undefined,
): void {
  if (own === undefined) {
    Reflect.deleteProperty(history, key);
  } else {
    Object.defineProperty(history, key, own);
  }
}

/** Handle of a running URL watcher. */
export interface UrlWatcher {
  /** Compares the URL with the last one seen; emits on change. */
  check(): void;
  stop: Unsubscribe;
}

/**
 * Calls `onChange(href, previous)` when the page URL changes.
 * Sources: wrapped `history.pushState`/`replaceState`, `popstate`,
 * `hashchange`, Navigation API `navigatesuccess`, and manual `check()`.
 * A content script runs in an isolated world, so the history wrap does not
 * see the site's own calls; callers also call `check()` on DOM mutations.
 */
export function watchUrl(
  target: UrlWatchTarget,
  onChange: (href: string, previous: string) => void,
): UrlWatcher {
  let last = target.location.href;
  let stopped = false;

  const check = (): void => {
    if (stopped) {
      return;
    }
    const href = target.location.href;
    if (href !== last) {
      const previous = last;
      last = href;
      onChange(href, previous);
    }
  };

  const { history } = target;
  const ownPush = Object.getOwnPropertyDescriptor(history, "pushState");
  const ownReplace = Object.getOwnPropertyDescriptor(history, "replaceState");
  const originalPush = history.pushState.bind(history);
  const originalReplace = history.replaceState.bind(history);
  const push: History["pushState"] = (...args) => {
    originalPush(...args);
    check();
  };
  const replace: History["replaceState"] = (...args) => {
    originalReplace(...args);
    check();
  };
  history.pushState = push;
  history.replaceState = replace;

  target.addEventListener("popstate", check);
  target.addEventListener("hashchange", check);
  target.navigation?.addEventListener("navigatesuccess", check);

  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (history.pushState === push) {
      unwrap(history, "pushState", ownPush);
    }
    if (history.replaceState === replace) {
      unwrap(history, "replaceState", ownReplace);
    }
    target.removeEventListener("popstate", check);
    target.removeEventListener("hashchange", check);
    target.navigation?.removeEventListener("navigatesuccess", check);
  };

  return { check, stop };
}
