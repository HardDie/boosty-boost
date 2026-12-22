import type { VideoSource } from "../boosty/types";
import { REQUEST_POLICY, type RequestPolicy, type StreamKind } from "../parity/policy";
import type { Quality } from "../storage/settings";
import { pickHeight } from "./quality";
import type { StreamChoice } from "./types";

/** MIME types passed to the engine; a known type avoids a probing request. */
export const STREAM_MIME: Readonly<Record<StreamKind, string>> = {
  dash: "application/dash+xml",
  hls: "application/x-mpegurl",
  mp4: "video/mp4",
};

/** MP4 height for `"auto"`, where the engine cannot adapt. */
export const AUTO_MP4_HEIGHT = 720;

/** The stream of `kind` in `video`, or `undefined` when the post has none. */
export function streamOf(
  video: VideoSource,
  kind: StreamKind,
  quality: Quality,
): StreamChoice | undefined {
  let url: string | undefined;
  if (kind === "mp4") {
    const height = pickHeight(
      video.mp4.map((file) => file.height),
      quality === "auto" ? AUTO_MP4_HEIGHT : quality,
    );
    url = video.mp4.find((file) => file.height === height)?.url;
  } else {
    url = video[kind];
  }
  return url === undefined ? undefined : { kind, url, mimeType: STREAM_MIME[kind] };
}

/** Streams to try in order: DASH, then HLS, then MP4 (ADR 010). */
export function streamOrder(policy: RequestPolicy = REQUEST_POLICY): StreamKind[] {
  return [policy.preferredStream, ...policy.fallbackStreams];
}
