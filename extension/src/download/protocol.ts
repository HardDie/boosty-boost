/**
 * Runtime messages between the player (content script) and the background
 * worker for downloads (roadmap step 12, UC-09).
 * Content scripts cannot call `chrome.downloads`; the background does.
 */

/** `type` of a download request message. */
export const DOWNLOAD_MESSAGE_TYPE = "boosty-boost/download";

/** Content script → background: save `url` as `filename`. */
export interface DownloadRequest {
  readonly type: typeof DOWNLOAD_MESSAGE_TYPE;
  readonly url: string;
  readonly filename: string;
}

/** Background → content script. */
export type DownloadResponse =
  | { readonly ok: true; readonly downloadId: number }
  | { readonly ok: false; readonly error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** True for a well-formed {@link DownloadRequest}. */
export function isDownloadRequest(value: unknown): value is DownloadRequest {
  return (
    isRecord(value) &&
    value["type"] === DOWNLOAD_MESSAGE_TYPE &&
    typeof value["url"] === "string" &&
    typeof value["filename"] === "string"
  );
}

/** True for a well-formed {@link DownloadResponse}. */
export function isDownloadResponse(value: unknown): value is DownloadResponse {
  if (!isRecord(value)) {
    return false;
  }
  return value["ok"] === true
    ? typeof value["downloadId"] === "number"
    : value["ok"] === false && typeof value["error"] === "string";
}
