import { describe, expect, it, vi } from "vitest";

import {
  type DownloadOptions,
  type DownloadRuntime,
  handleDownloadMessage,
  listenForDownloads,
  type SenderLike,
} from "./background";
import { DOWNLOAD_MESSAGE_TYPE, type DownloadResponse } from "./protocol";

const ID = "fndjhinjijfmabehhdgnpdclnhblphhm";
const SENDER: SenderLike = { id: ID, url: "https://boosty.to/pixel_devil/posts/abc" };
const URL_OK = "https://vd549.okcdn.ru/?expires=1&sig=x";
const NAME = "My video [720p].mp4";

function request(url = URL_OK, filename = NAME): unknown {
  return { type: DOWNLOAD_MESSAGE_TYPE, url, filename };
}

function fakeDownloads(result: () => Promise<number> = () => Promise.resolve(7)) {
  return { download: vi.fn<(options: DownloadOptions) => Promise<number>>(result) };
}

describe("handleDownloadMessage", () => {
  it("ignores other messages", () => {
    expect(handleDownloadMessage({ type: "x" }, SENDER, ID, fakeDownloads())).toBeUndefined();
  });

  it("starts one download with the given name", async () => {
    const downloads = fakeDownloads();
    await expect(handleDownloadMessage(request(), SENDER, ID, downloads)).resolves.toEqual({
      ok: true,
      downloadId: 7,
    });
    expect(downloads.download).toHaveBeenCalledTimes(1);
    expect(downloads.download).toHaveBeenCalledWith({
      url: URL_OK,
      filename: NAME,
      conflictAction: "uniquify",
      saveAs: false,
    });
  });

  it.each<[string, SenderLike]>([
    ["another extension", { id: "other", url: SENDER.url }],
    ["no url", { id: ID }],
    ["another site", { id: ID, url: "https://example.com/" }],
    ["the popup", { id: ID, url: `chrome-extension://${ID}/popup.html` }],
  ])("refuses %s", async (_name, sender) => {
    const downloads = fakeDownloads();
    await expect(handleDownloadMessage(request(), sender, ID, downloads)).resolves.toEqual({
      ok: false,
      error: "Download refused: unknown sender",
    });
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it("refuses links off the video CDN", async () => {
    const downloads = fakeDownloads();
    const reply = await handleDownloadMessage(
      request("https://evil.example/x.mp4"),
      SENDER,
      ID,
      downloads,
    );
    expect(reply).toEqual({
      ok: false,
      error: "Download refused: link is not on the Boosty video CDN",
    });
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it.each(["../evil.mp4", "run.exe", "CON.mp4"])("refuses the file name %s", async (name) => {
    const downloads = fakeDownloads();
    const reply = await handleDownloadMessage(request(URL_OK, name), SENDER, ID, downloads);
    expect(reply).toEqual({ ok: false, error: "Download refused: unsafe file name" });
    expect(downloads.download).not.toHaveBeenCalled();
  });

  it("reports a rejected download", async () => {
    const downloads = fakeDownloads(() => Promise.reject(new Error("Invalid filename")));
    await expect(handleDownloadMessage(request(), SENDER, ID, downloads)).resolves.toEqual({
      ok: false,
      error: "Download failed: Invalid filename",
    });
  });

  it("reports a throwing API", async () => {
    const downloads = fakeDownloads(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error reason
      throw "gone";
    });
    await expect(handleDownloadMessage(request(), SENDER, ID, downloads)).resolves.toEqual({
      ok: false,
      error: "Download failed: gone",
    });
  });
});

describe("listenForDownloads", () => {
  type Listener = Parameters<DownloadRuntime["onMessage"]["addListener"]>[0];

  function setup() {
    let listener: Listener | undefined;
    const runtime: DownloadRuntime = {
      id: ID,
      onMessage: {
        addListener: (next) => {
          listener = next;
        },
      },
    };
    const downloads = fakeDownloads();
    listenForDownloads(runtime, downloads);
    if (listener === undefined) {
      throw new Error("no listener");
    }
    return { listener, downloads };
  }

  it("answers download requests asynchronously", async () => {
    const { listener } = setup();
    const replies: DownloadResponse[] = [];
    const sendResponse = (reply: DownloadResponse): void => {
      replies.push(reply);
    };
    expect(listener(request(), SENDER, sendResponse)).toBe(true);
    await vi.waitFor(() => {
      expect(replies).toEqual([{ ok: true, downloadId: 7 }]);
    });
  });

  it("leaves other messages to other listeners", () => {
    const { listener, downloads } = setup();
    const sendResponse = vi.fn();
    expect(listener({ type: "other" }, SENDER, sendResponse)).toBeUndefined();
    expect(sendResponse).not.toHaveBeenCalled();
    expect(downloads.download).not.toHaveBeenCalled();
  });
});
