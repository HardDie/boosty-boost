import { OK_VIDEO_TYPE, type OkVideoBlock, type Post } from "./schema";
import type { Mp4Quality, Mp4Source, VideoSource } from "./types";

/** Nominal frame height of every progressive MP4 quality. */
export const MP4_QUALITY_HEIGHT: Readonly<Record<Mp4Quality, number>> = {
  tiny: 144,
  lowest: 240,
  low: 360,
  medium: 480,
  high: 720,
  full_hd: 1080,
  quad_hd: 1440,
  ultra_hd: 2160,
};

function isMp4Quality(type: string): type is Mp4Quality {
  return Object.hasOwn(MP4_QUALITY_HEIGHT, type);
}

function nonEmpty(value: string | null | undefined): string | undefined {
  return value === null || value === undefined || value.trim() === "" ? undefined : value;
}

function toVideoSource(block: OkVideoBlock): VideoSource {
  const urls = new Map<string, string>();
  for (const { type, url } of block.playerUrls) {
    if (url.trim() !== "" && !urls.has(type)) {
      urls.set(type, url);
    }
  }

  const mp4: Mp4Source[] = [];
  for (const [type, url] of urls) {
    if (isMp4Quality(type)) {
      mp4.push({ quality: type, height: MP4_QUALITY_HEIGHT[type], url });
    }
  }
  mp4.sort((a, b) => a.height - b.height);

  const { width, height } = block;
  const vid = nonEmpty(block.vid);
  const preview = nonEmpty(block.preview);
  const hls = urls.get("hls");
  const dash = urls.get("dash");
  const failoverHost = nonEmpty(block.failoverHost);
  return {
    id: block.id,
    title: block.title ?? "",
    duration: block.duration,
    timeCode: block.timeCode ?? 0,
    mp4,
    ...(vid === undefined ? {} : { vid }),
    ...(width === null || width === undefined ? {} : { width }),
    ...(height === null || height === undefined ? {} : { height }),
    ...(preview === undefined ? {} : { preview }),
    ...(hls === undefined ? {} : { hls }),
    ...(dash === undefined ? {} : { dash }),
    ...(failoverHost === undefined ? {} : { failoverHost }),
  };
}

function isOkVideo(block: Post["data"][number]): block is OkVideoBlock {
  return block.type === OK_VIDEO_TYPE;
}

/**
 * Lists the videos of a post in document order.
 * Empty URLs and unknown URL types are dropped.
 */
export function extractVideos(post: Post): VideoSource[] {
  return post.data.filter(isOkVideo).map(toVideoSource);
}
