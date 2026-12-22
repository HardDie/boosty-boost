import { fetchPost } from "../boosty/api";
import type { BoostyError, FetchFn } from "../boosty/types";
import { extractVideos } from "../boosty/videos";
import type { PlayerTarget } from "./types";

/** Options of {@link renderPlaceholder}. */
export interface PlaceholderOptions {
  readonly target: PlayerTarget;
  readonly fetch: FetchFn;
  /** Aborts the post request when the mount goes away. */
  readonly signal: AbortSignal;
  /** Runs when the viewer asks for Boosty's own player. */
  readonly onUseOriginal: () => void;
  /** Overrides the API origin; for tests. */
  readonly apiBase?: string;
}

/** Text shown while the post loads. */
export const LOADING_TEXT = "Loading…";

const STYLE = `
:host { all: initial; display: block; }
.box {
  box-sizing: border-box; aspect-ratio: 16 / 9; width: 100%;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  padding: 16px; background: #000; color: #fff; font: 14px/1.4 system-ui, sans-serif; text-align: center;
}
.title { font-size: 16px; font-weight: 600; margin: 0; }
.status { margin: 0; opacity: 0.8; }
.status[data-error] { color: #ff8a80; opacity: 1; }
button { font: inherit; padding: 4px 12px; cursor: pointer; }
`;

/** One plain line for a Boosty API error. */
export function describeBoostyError(error: BoostyError): string {
  switch (error.kind) {
    case "network":
      return `Network error: ${error.message}`;
    case "aborted":
      return "Request aborted";
    case "http":
      return `HTTP ${String(error.status)} ${error.statusText}`.trim();
    case "invalid-payload":
      return `Unexpected post data: ${error.message}`;
    case "video-not-found":
      return `Video ${error.videoId} not found in the post`;
  }
}

/**
 * Fills `shadow` with a stand-in for the real player (roadmap step 7).
 * Shows the video title from the post API and a loading line.
 * Resolves when the post is loaded, failed, or the signal fired.
 */
export async function renderPlaceholder(
  shadow: ShadowRoot,
  options: PlaceholderOptions,
): Promise<void> {
  const doc = shadow.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const box = doc.createElement("div");
  box.className = "box";
  const title = doc.createElement("p");
  title.className = "title";
  const status = doc.createElement("p");
  status.className = "status";
  status.textContent = LOADING_TEXT;
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Use Boosty player";
  button.addEventListener("click", options.onUseOriginal);
  box.append(title, status, button);
  shadow.replaceChildren(style, box);

  const { blog, postId, videoId } = options.target;
  const result = await fetchPost(blog, postId, {
    fetch: options.fetch,
    signal: options.signal,
    ...(options.apiBase === undefined ? {} : { apiBase: options.apiBase }),
  });
  if (options.signal.aborted) {
    return;
  }
  if (!result.ok) {
    status.textContent = `Could not load the video: ${describeBoostyError(result.error)}`;
    status.setAttribute("data-error", "");
    return;
  }
  const videos = extractVideos(result.value);
  const video = videoId === undefined ? videos[0] : videos.find((v) => v.id === videoId);
  if (video === undefined) {
    status.textContent = "No video found in this post";
    status.setAttribute("data-error", "");
    return;
  }
  title.textContent = video.title === "" ? (result.value.title ?? "") : video.title;
}
