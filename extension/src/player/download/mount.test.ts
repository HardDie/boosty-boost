// The download menu inside the real player renderer (roadmap step 12).
import { afterEach, describe, expect, it, vi } from "vitest";

import { loadFixture } from "../../boosty/__fixtures__/load";
import type { FetchFn } from "../../boosty/types";
import { isSafeMp4Filename } from "../../download/filename";
import { isVideoCdnUrl } from "../../download/hosts";
import { POST_ID, VIDEO_ID } from "../../page/__fixtures__/dom";
import { createMemoryStore } from "../../storage/kv-store";
import { createPositionStore } from "../../storage/positions";
import { DEFAULT_SETTINGS } from "../../storage/settings";
import { createPlayerRenderer, type PlayerDeps } from "../mount-player";
import { FakeEngine, FakeNetwork } from "../testing";
import type { DownloadRequester } from "./client";

async function mount(download?: DownloadRequester) {
  const fetch = vi.fn<FetchFn>(() =>
    Promise.resolve(new Response(JSON.stringify(loadFixture("post-public.json")))),
  );
  const deps: PlayerDeps = {
    engine: { css: "", create: () => new FakeEngine() },
    settings: () => DEFAULT_SETTINGS,
    saveSettings: () => undefined,
    positions: createPositionStore({ store: createMemoryStore() }),
    network: new FakeNetwork(),
    ...(download === undefined ? {} : { download }),
  };
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const abort = new AbortController();
  await createPlayerRenderer(deps)(shadow, {
    target: { blog: "pixel_devil", postId: POST_ID, videoId: VIDEO_ID },
    fetch,
    signal: abort.signal,
    onUseOriginal: () => undefined,
    onKeepOriginal: () => undefined,
  });
  return { shadow, fetch, abort };
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("download in the player", () => {
  it("has no button without a downloader", async () => {
    const t = await mount();
    expect(t.shadow.querySelector(".bb-download")).toBeNull();
    t.abort.abort();
  });

  it("saves the smallest file with a fresh link and the title", async () => {
    const request = vi.fn<DownloadRequester>(() => Promise.resolve({ ok: true, downloadId: 9 }));
    const t = await mount(request);
    const actions = t.shadow.querySelector('[data-slot="actions"]');
    expect(actions?.querySelector(".bb-download-toggle")).not.toBeNull();
    actions?.querySelector<HTMLButtonElement>(".bb-download-toggle")?.click();
    const items = [...t.shadow.querySelectorAll<HTMLButtonElement>(".bb-download-item")];
    expect(items.map((item) => item.textContent)).toEqual([
      "2160p",
      "1440p",
      "1080p",
      "720p",
      "480p",
      "360p",
      "240p",
      "144p",
    ]);
    expect(t.fetch).toHaveBeenCalledTimes(1);
    items.at(-1)?.click();
    await vi.waitFor(() => {
      expect(request).toHaveBeenCalledTimes(1);
    });
    expect(t.fetch).toHaveBeenCalledTimes(2);
    const [call] = request.mock.calls;
    const sent = call?.[0];
    expect(isVideoCdnUrl(sent?.url ?? "")).toBe(true);
    expect(sent?.filename).toMatch(/^Большая.* \[144p\]\.mp4$/);
    expect(isSafeMp4Filename(sent?.filename ?? "")).toBe(true);
    await vi.waitFor(() => {
      const toasts = t.shadow.querySelector('[data-slot="overlay"] .bb-toasts');
      expect(toasts?.lastElementChild?.textContent).toMatch(/^Download started: Большая/);
    });
    t.abort.abort();
    expect(t.shadow.querySelector(".bb-download")).toBeNull();
  });
});
