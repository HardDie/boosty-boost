import { findPlayerRoots, resolvePlayer, sameTarget } from "./selectors";
import type { FoundPlayer } from "./types";

/** Options of {@link createPlayerDetector}. */
export interface DetectorOptions {
  /** Node to scan and observe, usually `document`. */
  readonly root: ParentNode & Node;
  /** Current page URL; read on every scan. */
  readonly getPageUrl: () => string;
  readonly onFound: (player: FoundPlayer) => void;
  readonly onRemoved: (player: FoundPlayer) => void;
  /** Runs before each scan caused by a DOM mutation (URL check). */
  readonly onMutation?: () => void;
  /** Injected for tests; defaults to the global one. */
  readonly MutationObserver?: typeof MutationObserver;
}

/** Handle of a running detector. */
export interface PlayerDetector {
  /** Syncs the found players with the DOM; safe to call any time. */
  scan(): void;
  /** Players found and not removed yet, in discovery order. */
  players(): FoundPlayer[];
  /** Stops observing; emits nothing for the players still found. */
  stop(): void;
}

/** Attributes whose change can move a player to another post or video. */
const WATCHED_ATTRIBUTES = ["id", "data-post-id", "class", "href"];

/**
 * Watches `root` for Boosty video players.
 * Each player element is reported once by `onFound`.
 * `onRemoved` fires when it leaves the DOM or stops resolving.
 * When an element starts pointing to another video, it is removed and found again.
 */
export function createPlayerDetector(options: DetectorOptions): PlayerDetector {
  const found = new Map<HTMLElement, FoundPlayer>();
  let stopped = false;

  const remove = (element: HTMLElement): void => {
    const player = found.get(element);
    if (player !== undefined) {
      found.delete(element);
      options.onRemoved(player);
    }
  };

  const scan = (): void => {
    if (stopped) {
      return;
    }
    const pageUrl = options.getPageUrl();
    const current = new Set(findPlayerRoots(options.root));
    for (const element of [...found.keys()]) {
      if (!current.has(element)) {
        remove(element);
      }
    }
    for (const element of current) {
      const target = resolvePlayer(element, pageUrl);
      const known = found.get(element);
      if (known !== undefined && target !== null && sameTarget(known.target, target)) {
        continue;
      }
      remove(element);
      if (target !== null) {
        const player: FoundPlayer = { element, target };
        found.set(element, player);
        options.onFound(player);
      }
    }
  };

  const Observer = options.MutationObserver ?? globalThis.MutationObserver;
  const observer = new Observer(() => {
    options.onMutation?.();
    scan();
  });
  observer.observe(options.root, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: WATCHED_ATTRIBUTES,
  });
  scan();

  return {
    scan,
    players: () => [...found.values()],
    stop: () => {
      stopped = true;
      observer.disconnect();
    },
  };
}
