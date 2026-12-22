import {
  DOWNLOAD_MESSAGE_TYPE,
  type DownloadRequest,
  type DownloadResponse,
  isDownloadResponse,
} from "../../download/protocol";

/** Asks the background worker to save a file; never rejects. */
export type DownloadRequester = (
  request: Omit<DownloadRequest, "type">,
) => Promise<DownloadResponse>;

/** The part of `chrome.runtime` (WXT `browser.runtime`) the client uses. */
export interface MessageRuntime {
  sendMessage(message: unknown): Promise<unknown>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Sends download requests with `runtime.sendMessage`.
 * An invalidated extension context throws; that becomes an error response.
 */
export function createRuntimeDownloader(runtime: () => MessageRuntime): DownloadRequester {
  return async ({ url, filename }) => {
    try {
      const reply = await runtime().sendMessage({ type: DOWNLOAD_MESSAGE_TYPE, url, filename });
      return isDownloadResponse(reply)
        ? reply
        : { ok: false, error: "Download failed: no answer from the extension" };
    } catch (error) {
      return { ok: false, error: `Download failed: ${errorText(error)}` };
    }
  };
}
