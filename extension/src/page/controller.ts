import type { FetchFn } from "../boosty/types";
import { createPlayerDetector } from "./detector";
import { seekOriginal, takeOriginalPosition, validPosition } from "./handoff";
import { type Mount, mountReplacement } from "./mount";
import { renderPlaceholder } from "./placeholder";
import { mountReturnButton } from "./return-button";
import type { FoundPlayer, KeepReason, PlayerRenderer, PlayerTarget, Unsubscribe } from "./types";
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
  /** The viewer's token for post API calls; defaults to the `auth` cookie. */
  readonly getAccessToken?: () => string | null;
  /** Injected for tests; defaults to the global one. */
  readonly MutationObserver?: typeof MutationObserver;
  /** Fills each mount; defaults to the loading placeholder (tests). */
  readonly renderPlayer?: PlayerRenderer;
}

/** Marks an original kept because ours cannot play it; the value is the reason. */
export const KEPT_ATTRIBUTE = "data-boosty-boost-kept";

/** A live replacement of one player. */
interface Active {
  readonly mount: Mount;
  readonly abort: AbortController;
  readonly target: PlayerTarget;
}

/** An original player the viewer switched back to. */
interface Kept {
  readonly target: PlayerTarget;
  /** Our position handed to the original; the way back falls back to it. */
  readonly handed: number | undefined;
  /** Cancels a seek that waits for the original's metadata. */
  readonly cancelSeek: Unsubscribe;
  /** Removes the "Use Boosty Boost player" button. */
  readonly removeButton: Unsubscribe;
}

/** Handle of the page integration. */
export interface PageHandle {
  /** Players currently replaced by ours. */
  mounted(): HTMLElement[];
  /**
   * Restores one original player and seeks it to `position` (seconds).
   * It stays original until it leaves the DOM or the viewer switches back.
   */
  restore(element: HTMLElement, position?: number): void;
  stop: Unsubscribe;
}

/**
 * Wires the URL watcher, the player detector and the mounter.
 * Every found player is replaced once, unless `useOriginalPlayer()` is true
 * or the viewer switched it back to the original.
 * Switching keeps the playback position both ways (UC-08 1a).
 */
export function startPage(options: PageOptions): PageHandle {
  const active = new Map<HTMLElement, Active>();
  const kept = new Map<HTMLElement, Kept>();
  const render: PlayerRenderer = options.renderPlayer ?? renderPlaceholder;

  const dispose = (element: HTMLElement): void => {
    const entry = active.get(element);
    if (entry !== undefined) {
      active.delete(element);
      entry.abort.abort();
      entry.mount.restore();
    }
  };

  const release = (element: HTMLElement): Kept | undefined => {
    const entry = kept.get(element);
    if (entry !== undefined) {
      kept.delete(element);
      entry.cancelSeek();
      entry.removeButton();
      element.removeAttribute(KEPT_ATTRIBUTE);
    }
    return entry;
  };

  const restore = (element: HTMLElement, position?: number): void => {
    const entry = active.get(element);
    if (entry === undefined) {
      return;
    }
    dispose(element);
    // After `dispose`: restoring a plain `src` reloads the video.
    const handed = validPosition(position);
    kept.set(element, {
      target: entry.target,
      handed,
      cancelSeek: handed === undefined ? () => undefined : seekOriginal(element, handed),
      removeButton: mountReturnButton(element, () => {
        const back = release(element);
        if (back !== undefined) {
          replace(element, back.target, back.handed);
        }
      }),
    });
  };

  /**
   * No access or no video: the original comes back as it was (roadmap step 26).
   * It stays until it leaves the DOM; no return button, since ours cannot play it.
   * The reason sits in `data-boosty-boost-kept`, a quiet log for DevTools.
   */
  const keep = (element: HTMLElement, reason: KeepReason): void => {
    const entry = active.get(element);
    if (entry === undefined) {
      return;
    }
    dispose(element);
    element.setAttribute(KEPT_ATTRIBUTE, reason);
    kept.set(element, {
      target: entry.target,
      handed: undefined,
      cancelSeek: () => undefined,
      removeButton: () => undefined,
    });
  };

  /** Mounts ours where the original is; `fallback` is used when it never played. */
  const replace = (element: HTMLElement, target: PlayerTarget, fallback?: number): void => {
    // Read before the mount: suppression may reload the video.
    const startAt = takeOriginalPosition(element) ?? fallback;
    const mount = mountReplacement(
      element,
      options.MutationObserver === undefined ? {} : { MutationObserver: options.MutationObserver },
    );
    const abort = new AbortController();
    active.set(element, { mount, abort, target });
    void render(mount.shadow, {
      target,
      fetch: options.fetch,
      signal: abort.signal,
      onUseOriginal: (position) => {
        restore(element, position);
      },
      onKeepOriginal: (reason) => {
        keep(element, reason);
      },
      ...(startAt === undefined ? {} : { startAt }),
      ...(options.apiBase === undefined ? {} : { apiBase: options.apiBase }),
      ...(options.getAccessToken === undefined ? {} : { getAccessToken: options.getAccessToken }),
    });
  };

  const onFound = ({ element, target }: FoundPlayer): void => {
    if (active.has(element) || kept.has(element) || options.useOriginalPlayer()) {
      return;
    }
    replace(element, target);
  };

  const onRemoved = ({ element }: FoundPlayer): void => {
    release(element);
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
      for (const element of [...kept.keys()]) {
        release(element);
      }
    },
  };
}
