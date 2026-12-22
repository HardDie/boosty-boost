import type { Mp4Source, VideoSource } from "../../boosty/types";

/** One entry of the download menu. */
export interface DownloadChoice {
  readonly source: Mp4Source;
  /** Shown in the menu and the file name, for example `720p`. */
  readonly label: string;
}

/** `720p` for a 720 px high file. */
export function qualityLabel(source: Mp4Source): string {
  return `${String(source.height)}p`;
}

/** Progressive MP4 files of `video`, highest quality first. */
export function downloadChoices(video: VideoSource): DownloadChoice[] {
  return [...video.mp4]
    .sort((a, b) => b.height - a.height)
    .map((source) => ({ source, label: qualityLabel(source) }));
}
