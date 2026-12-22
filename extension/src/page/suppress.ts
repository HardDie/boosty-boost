/** Undoes {@link suppressVideos}. */
export type Release = () => void;

interface Saved {
  readonly muted: boolean;
  /** Plain `src` attribute we took away; null when left in place. */
  readonly src: string | null;
}

/** Lists `<video>` elements under `root`, entering open shadow roots. */
export function collectVideos(root: ParentNode): {
  videos: HTMLVideoElement[];
  shadows: ShadowRoot[];
} {
  const videos: HTMLVideoElement[] = [];
  const shadows: ShadowRoot[] = [];
  const visit = (node: ParentNode): void => {
    for (const el of node.querySelectorAll("*")) {
      if (el instanceof HTMLVideoElement) {
        videos.push(el);
      }
      if (el.shadowRoot !== null) {
        shadows.push(el.shadowRoot);
        visit(el.shadowRoot);
      }
    }
  };
  visit(root);
  return { videos, shadows };
}

/** Stops network use of a `<video>` whose `src` is a plain URL. */
function takeSrc(video: HTMLVideoElement): string | null {
  const src = video.getAttribute("src");
  if (src === null || src === "" || src.startsWith("blob:")) {
    return null;
  }
  video.removeAttribute("src");
  video.load();
  return src;
}

/** How often to look for new shadow roots; attaching one fires no mutation. */
export const SWEEP_INTERVAL_MS = 500;

/**
 * Keeps every `<video>` under `container` paused and muted.
 * Videos created later (Boosty builds its player lazily) are caught too:
 * by a MutationObserver, and by a timer for newly attached shadow roots.
 * A plain `src` is removed to stop loading; blob and MSE sources stay.
 * The returned function restores `muted` and `src`; it does not play.
 */
export function suppressVideos(
  container: HTMLElement,
  Observer: typeof MutationObserver = globalThis.MutationObserver,
): Release {
  const saved = new Map<HTMLVideoElement, Saved>();
  const watched = new WeakSet<Node>();
  const onPlay = (event: Event): void => {
    (event.currentTarget as HTMLVideoElement).pause();
  };

  const observer = new Observer(() => {
    sweep();
  });
  const watch = (node: Node): void => {
    if (!watched.has(node)) {
      watched.add(node);
      observer.observe(node, { childList: true, subtree: true });
    }
  };

  function sweep(): void {
    const { videos, shadows } = collectVideos(container);
    for (const shadow of shadows) {
      watch(shadow);
    }
    for (const video of videos) {
      if (saved.has(video)) {
        continue;
      }
      saved.set(video, { muted: video.muted, src: takeSrc(video) });
      video.addEventListener("play", onPlay);
      video.muted = true;
      video.pause();
    }
  }

  watch(container);
  sweep();
  const timer = setInterval(sweep, SWEEP_INTERVAL_MS);

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    clearInterval(timer);
    observer.disconnect();
    for (const [video, { muted, src }] of saved) {
      video.removeEventListener("play", onPlay);
      video.muted = muted;
      if (src !== null) {
        video.setAttribute("src", src);
        video.load();
      }
    }
    saved.clear();
  };
}
