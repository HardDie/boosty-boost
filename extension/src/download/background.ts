// Background side of downloads (roadmap step 12, UC-09).
// Content scripts cannot call `chrome.downloads`, so they ask here.
import { isBoostyUrl } from "../shared/match";
import { isSafeMp4Filename } from "./filename";
import { isVideoCdnUrl } from "./hosts";
import { type DownloadResponse, isDownloadRequest } from "./protocol";

/** Options of `chrome.downloads.download` that we use. */
export interface DownloadOptions {
  readonly url: string;
  readonly filename: string;
  readonly conflictAction: "uniquify";
  readonly saveAs: false;
}

/** The part of `chrome.downloads` the handler uses. */
export interface DownloadsApi {
  download(options: DownloadOptions): Promise<number>;
}

/** The parts of `chrome.runtime.MessageSender` the handler checks. */
export interface SenderLike {
  readonly id?: string | undefined;
  readonly url?: string | undefined;
}

/** The parts of `chrome.runtime` the listener uses. */
export interface DownloadRuntime {
  readonly id: string;
  readonly onMessage: {
    addListener(
      listener: (
        message: unknown,
        sender: SenderLike,
        sendResponse: (response: DownloadResponse) => void,
      ) => boolean | undefined,
    ): void;
  };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Handles one runtime message.
 * Returns undefined when the message is not a download request.
 * Rejects senders other than our content script on boosty.to,
 * links off the video CDN and unsafe file names.
 */
export function handleDownloadMessage(
  message: unknown,
  sender: SenderLike,
  extensionId: string,
  downloads: DownloadsApi,
): Promise<DownloadResponse> | undefined {
  if (!isDownloadRequest(message)) {
    return undefined;
  }
  const reject = (error: string): Promise<DownloadResponse> =>
    Promise.resolve({ ok: false, error });
  if (sender.id !== extensionId || sender.url === undefined || !isBoostyUrl(sender.url)) {
    return reject("Download refused: unknown sender");
  }
  if (!isVideoCdnUrl(message.url)) {
    return reject("Download refused: link is not on the Boosty video CDN");
  }
  if (!isSafeMp4Filename(message.filename)) {
    return reject("Download refused: unsafe file name");
  }
  let started: Promise<number>;
  try {
    started = downloads.download({
      url: message.url,
      filename: message.filename,
      conflictAction: "uniquify",
      saveAs: false,
    });
  } catch (error) {
    return reject(`Download failed: ${errorText(error)}`);
  }
  return started.then(
    (downloadId): DownloadResponse => ({ ok: true, downloadId }),
    (error: unknown): DownloadResponse => ({
      ok: false,
      error: `Download failed: ${errorText(error)}`,
    }),
  );
}

/** Registers the download message listener; call synchronously at startup. */
export function listenForDownloads(runtime: DownloadRuntime, downloads: DownloadsApi): void {
  runtime.onMessage.addListener((message, sender, sendResponse) => {
    const reply = handleDownloadMessage(message, sender, runtime.id, downloads);
    if (reply === undefined) {
      return undefined;
    }
    void reply.then(sendResponse);
    // Keeps the channel open for the async reply.
    return true;
  });
}
