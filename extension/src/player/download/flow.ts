import { describeBoostyError } from "../../boosty/describe";
import type { BoostyResult, Mp4Quality, VideoSource } from "../../boosty/types";
import { downloadFilename } from "../../download/filename";
import type { DownloadRequester } from "./client";
import { qualityLabel } from "./qualities";

/** What {@link startDownload} needs. */
export interface DownloadFlowDeps {
  /** Fresh sources from the post API (`PlayerHandle.refreshSource`). */
  readonly refresh: () => Promise<BoostyResult<VideoSource>>;
  readonly request: DownloadRequester;
  /** Title for the file name. */
  readonly title: string;
}

/** Outcome of one download attempt. */
export type DownloadOutcome =
  { readonly ok: true; readonly filename: string } | { readonly ok: false; readonly error: string };

/**
 * Saves the MP4 of `quality` (UC-09).
 * Links are signed, expire and are IP-bound, so it always fetches fresh ones
 * first. Then it sends one download request; nothing else (ADR 009).
 */
export async function startDownload(
  quality: Mp4Quality,
  deps: DownloadFlowDeps,
): Promise<DownloadOutcome> {
  const fresh = await deps.refresh();
  if (!fresh.ok) {
    return { ok: false, error: `Fresh link failed: ${describeBoostyError(fresh.error)}` };
  }
  const source = fresh.value.mp4.find((item) => item.quality === quality);
  if (source === undefined) {
    return { ok: false, error: "This quality is no longer available" };
  }
  const filename = downloadFilename(deps.title, qualityLabel(source));
  const reply = await deps.request({ url: source.url, filename });
  return reply.ok ? { ok: true, filename } : { ok: false, error: reply.error };
}
