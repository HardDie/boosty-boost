import { describe, expect, it, vi } from "vitest";

import { DOWNLOAD_MESSAGE_TYPE } from "../../download/protocol";
import { createRuntimeDownloader, type MessageRuntime } from "./client";

const REQUEST = { url: "https://vd1.okcdn.ru/x", filename: "a [144p].mp4" };

function runtime(reply: () => Promise<unknown>) {
  return { sendMessage: vi.fn<MessageRuntime["sendMessage"]>(reply) };
}

describe("createRuntimeDownloader", () => {
  it("sends one message and returns the answer", async () => {
    const api = runtime(() => Promise.resolve({ ok: true, downloadId: 5 }));
    await expect(createRuntimeDownloader(() => api)(REQUEST)).resolves.toEqual({
      ok: true,
      downloadId: 5,
    });
    expect(api.sendMessage).toHaveBeenCalledTimes(1);
    expect(api.sendMessage).toHaveBeenCalledWith({ type: DOWNLOAD_MESSAGE_TYPE, ...REQUEST });
  });

  it("passes on a refusal", async () => {
    const api = runtime(() => Promise.resolve({ ok: false, error: "refused" }));
    await expect(createRuntimeDownloader(() => api)(REQUEST)).resolves.toEqual({
      ok: false,
      error: "refused",
    });
  });

  it("reports a missing answer", async () => {
    const api = runtime(() => Promise.resolve(undefined));
    await expect(createRuntimeDownloader(() => api)(REQUEST)).resolves.toEqual({
      ok: false,
      error: "Download failed: no answer from the extension",
    });
  });

  it("reports a rejected message", async () => {
    const api = runtime(() => Promise.reject(new Error("Receiving end does not exist.")));
    await expect(createRuntimeDownloader(() => api)(REQUEST)).resolves.toEqual({
      ok: false,
      error: "Download failed: Receiving end does not exist.",
    });
  });

  it("reports a lost extension context", async () => {
    const download = createRuntimeDownloader(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- a non-Error reason
      throw "Extension context invalidated.";
    });
    await expect(download(REQUEST)).resolves.toEqual({
      ok: false,
      error: "Download failed: Extension context invalidated.",
    });
  });
});
