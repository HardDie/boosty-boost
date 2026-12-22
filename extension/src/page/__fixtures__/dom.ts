import { vi } from "vitest";

import { loadHtml } from "./load";

/** Test post page URL; matches `post-page.html`. */
export const POST_URL = "https://boosty.to/pixel_devil/posts/26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9";
/** Test blog feed URL; matches `feed.html`. */
export const FEED_URL = "https://boosty.to/pixel_devil";
export const POST_ID = "26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9";
export const VIDEO_ID = "46fdb24a-90f0-4f79-ba2d-3f2afe2cbc1a";
export const SECOND_POST_ID = "f6a7e4a7-5559-48ca-8191-37830a86e764";
export const SECOND_VIDEO_ID = "e61e41f3-7fd4-4387-a9fe-783f791f1d87";

/** Puts a fixture into `document.body` and returns the body. */
export function useFixture(name: "post-page.html" | "feed.html"): HTMLElement {
  document.body.innerHTML = loadHtml(name);
  return document.body;
}

/** Waits for pending MutationObserver callbacks and promise jobs. */
export async function flush(): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

/** jsdom has no media playback; stubs `pause` and `load`. */
export function stubMedia(): { pause: ReturnType<typeof vi.fn>; load: ReturnType<typeof vi.fn> } {
  const pause = vi.fn();
  const load = vi.fn();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(pause);
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(load);
  return { pause, load };
}

/** Adds a `<video>` inside an open shadow root, like `vk-video-player` does. */
export function attachShadowVideo(root: ParentNode): HTMLVideoElement {
  const holder = root.querySelector(".shadow-root-container");
  if (holder === null) {
    throw new Error("fixture has no .shadow-root-container");
  }
  const shadow = holder.shadowRoot ?? holder.attachShadow({ mode: "open" });
  const video = document.createElement("video");
  shadow.append(video);
  return video;
}

/** Points jsdom's location at `url` without a reload. */
export function setUrl(url: string): void {
  window.history.replaceState(null, "", url);
}
