import { collectVideos } from "./suppress";
import type { Unsubscribe } from "./types";

/** `HTMLMediaElement.HAVE_METADATA`; jsdom lacks the constant on instances. */
const HAVE_METADATA = 1;

const noop: Unsubscribe = () => undefined;

/** A playback position worth handing over: a finite number above 0. */
export function validPosition(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined;
}

/** The first `<video>` of Boosty's player, open shadow roots included. */
function originalVideo(root: HTMLElement): HTMLVideoElement | undefined {
  try {
    return collectVideos(root).videos[0];
  } catch {
    return undefined;
  }
}

/**
 * Pauses the original `<video>` and reads where it is (UC-08 1a).
 * Undefined when there is no video, it never played, or the time is not valid.
 * Never throws: Boosty's markup is not ours.
 */
export function takeOriginalPosition(root: HTMLElement): number | undefined {
  const video = originalVideo(root);
  if (video === undefined) {
    return undefined;
  }
  try {
    video.pause();
    // A never played video may still show Boosty's own resume point.
    return video.played.length > 0 ? validPosition(video.currentTime) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Seeks the original `<video>` to `position` once its metadata is there.
 * Never plays it. Returns a function that cancels a pending seek.
 */
export function seekOriginal(root: HTMLElement, position: number): Unsubscribe {
  const video = originalVideo(root);
  if (video === undefined) {
    return noop;
  }
  const apply = (): void => {
    try {
      const { duration } = video;
      if (!Number.isFinite(duration) || position < duration) {
        video.currentTime = position;
      }
    } catch {
      // A broken media element keeps its own position.
    }
  };
  if (video.readyState >= HAVE_METADATA) {
    apply();
    return noop;
  }
  video.addEventListener("loadedmetadata", apply, { once: true });
  return () => {
    video.removeEventListener("loadedmetadata", apply);
  };
}
