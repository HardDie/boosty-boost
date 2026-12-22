import type { FetchFn } from "../boosty/types";
import { createPlayerDetector } from "./detector";
import { type Mount, mountReplacement } from "./mount";
import { renderPlaceholder } from "./placeholder";
import type { FoundPlayer, PlayerRenderer, Unsubscribe } from "./types";
import { type UrlWatchTarget, watchUrl } from "./url-watcher";

/** Options of {@link startPage}. */
export interface PageOptions {
  readonly document: Document;
  /** Usually `window`. */
  readonly window: UrlWatchTarget;
  readonly fetch: FetchFn;
  /** True keeps Boosty's player; read for each player found. */
  readonly useOriginalPlayer: () => boolean;
  /** Overrides the API origin; for tests. */
  readonly apiBase?: string;
  /** Injected for tests; defaults to the global one. */
  readonly MutationObserver?: typeof MutationObserver;
  /** Fills each mount; defaults to the loading placeholder (tests). */
  readonly renderPlayer?: PlayerRenderer;
}

/** A live replacement of one player. */
interface Active {
  readonly mount: Mount;
  readonly abort: AbortController;
}

/** Handle of the page integration. */
export interface PageHandle {
  /** Players currently replaced by ours. */
  mounted(): HTMLElement[];
  /** Restores one original player; it stays original until it leaves the DOM. */
  restore(element: HTMLElement): void;
  stop: Unsubscribe;
}

/**
 * Wires the URL watcher, the player detector and the mounter.
 * Every found player is replaced once, unless `useOriginalPlayer()` is true
 * or the viewer switched it back to the original.
 */
export function startPage(options: PageOptions): PageHandle {
  const active = new Map<HTMLElement, Active>();
  const keptOriginal = new Set<HTMLElement>();
  const render: PlayerRenderer = options.renderPlayer ?? renderPlaceholder;

  const dispose = (element: HTMLElement): void => {
    const entry = active.get(element);
    if (entry !== undefined) {
      active.delete(element);
      entry.abort.abort();
      entry.mount.restore();
    }
  };

  const restore = (element: HTMLElement): void => {
    if (active.has(element)) {
      keptOriginal.add(element);
      dispose(element);
    }
  };

  const onFound = ({ element, target }: FoundPlayer): void => {
    if (active.has(element) || keptOriginal.has(element) || options.useOriginalPlayer()) {
      return;
    }
    const mount = mountReplacement(
      element,
      options.MutationObserver === undefined ? {} : { MutationObserver: options.MutationObserver },
    );
    const abort = new AbortController();
    active.set(element, { mount, abort });
    void render(mount.shadow, {
      target,
      fetch: options.fetch,
      signal: abort.signal,
      onUseOriginal: () => {
        restore(element);
      },
      ...(options.apiBase === undefined ? {} : { apiBase: options.apiBase }),
    });
  };

  const onRemoved = ({ element }: FoundPlayer): void => {
    keptOriginal.delete(element);
    dispose(element);
  };

  const detector = createPlayerDetector({
    root: options.document,
    getPageUrl: () => options.window.location.href,
    onFound,
    onRemoved,
    // Runs from the observer callback only, after `url` is set.
    onMutation: () => {
      url.check();
    },
    ...(options.MutationObserver === undefined
      ? {}
      : { MutationObserver: options.MutationObserver }),
  });
  const url = watchUrl(options.window, () => {
    detector.scan();
  });

  return {
    mounted: () => [...active.keys()],
    restore,
    stop: () => {
      url.stop();
      detector.stop();
      for (const element of [...active.keys()]) {
        dispose(element);
      }
      keptOriginal.clear();
    },
  };
}
