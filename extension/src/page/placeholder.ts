import { fetchPost } from "../boosty/api";
import { describeBoostyError } from "../boosty/describe";
import type { VideoSource } from "../boosty/types";
import { extractVideos } from "../boosty/videos";
import { themeCss, videoTokensCss } from "../shared/theme";
import type { RenderOptions } from "./types";

export { describeBoostyError };

/** Options of {@link renderPlaceholder}. */
export type PlaceholderOptions = RenderOptions;

/** The video a placeholder found. */
export interface LoadedVideo {
  readonly video: VideoSource;
  /** Video title, else the post title. */
  readonly title: string;
}

/** Text shown while the post loads. */
export const LOADING_TEXT = "Loading…";

const STYLE = `
${themeCss(":host")}
${videoTokensCss(".box")}
:host { all: initial; display: block; }
.box {
  position: relative; overflow: hidden; box-sizing: border-box; aspect-ratio: 16 / 9; width: 100%;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: var(--bb-space-3); padding: var(--bb-space-4); border-radius: var(--bb-radius-md);
  background: #111; color: var(--bb-text); font: 14px/1.4 var(--bb-font); text-align: center;
}
.box::before {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(100deg, transparent 30%, rgba(255, 255, 255, 0.05) 50%, transparent 70%);
  background-size: 200% 100%; animation: bb-shimmer 1.6s linear infinite;
}
.box > * { position: relative; }
.spinner {
  width: 40px; height: 40px; box-sizing: border-box; border-radius: 50%;
  border: 3px solid rgba(255, 255, 255, 0.16); border-top-color: var(--bb-accent);
  animation: bb-spin 0.9s linear infinite;
}
.box:has(.status[data-error]) .spinner, .box:has(.status[data-error])::before { display: none; }
.title { font-size: 16px; font-weight: 600; margin: 0; }
.title:empty { display: none; }
.status { margin: 0; color: var(--bb-muted); }
.status[data-error] { color: var(--bb-danger); }
button {
  font: 500 12px/1.4 var(--bb-font); padding: 4px 10px; cursor: pointer; color: var(--bb-muted);
  background: transparent; border: 1px solid var(--bb-border); border-radius: var(--bb-radius-md);
  transition: color var(--bb-duration), background-color var(--bb-duration);
}
button:hover { color: var(--bb-text); background: var(--bb-surface-hover); }
button:focus-visible { outline: none; color: var(--bb-text); box-shadow: var(--bb-focus); }
@keyframes bb-spin { to { transform: rotate(360deg); } }
@keyframes bb-shimmer { from { background-position: 100% 0; } to { background-position: -100% 0; } }
@media (prefers-reduced-motion: reduce) {
  .spinner, .box::before { animation: none; }
}
`;

function isPlayable(video: VideoSource): boolean {
  return video.dash !== undefined || video.hls !== undefined || video.mp4.length > 0;
}

/**
 * Fills `shadow` with the loading view: spinner, title, a status line and a
 * "Use Boosty player" button. The player replaces it once the post loads.
 * Resolves with the video, or `undefined` when it failed or the signal fired.
 * No access or no playable video calls `onKeepOriginal` instead of an error.
 */
export async function renderPlaceholder(
  shadow: ShadowRoot,
  options: PlaceholderOptions,
): Promise<LoadedVideo | undefined> {
  const doc = shadow.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const box = doc.createElement("div");
  box.className = "box";
  const spinner = doc.createElement("div");
  spinner.className = "spinner";
  spinner.setAttribute("aria-hidden", "true");
  const title = doc.createElement("p");
  title.className = "title";
  const status = doc.createElement("p");
  status.className = "status";
  status.textContent = LOADING_TEXT;
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Use Boosty player";
  button.addEventListener("click", () => {
    options.onUseOriginal();
  });
  box.append(spinner, title, status, button);
  shadow.replaceChildren(style, box);

  const { blog, postId, videoId } = options.target;
  const result = await fetchPost(blog, postId, {
    fetch: options.fetch,
    signal: options.signal,
    ...(options.apiBase === undefined ? {} : { apiBase: options.apiBase }),
    ...(options.getAccessToken === undefined ? {} : { getAccessToken: options.getAccessToken }),
  });
  if (options.signal.aborted) {
    return undefined;
  }
  if (!result.ok && result.error.kind === "no-access") {
    options.onKeepOriginal("no-access");
    return undefined;
  }
  if (!result.ok) {
    status.textContent = `Could not load the video: ${describeBoostyError(result.error)}`;
    status.setAttribute("data-error", "");
    return undefined;
  }
  const videos = extractVideos(result.value);
  const video = videoId === undefined ? videos[0] : videos.find((v) => v.id === videoId);
  if (video === undefined || !isPlayable(video)) {
    // Another kind of player, or a video still processing: Boosty's player knows it.
    options.onKeepOriginal("no-video");
    return undefined;
  }
  title.textContent = video.title === "" ? (result.value.title ?? "") : video.title;
  return { video, title: title.textContent };
}
