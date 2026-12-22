import { downloadFilename } from "../../src/download/filename";
import { expect, test } from "../support/fixtures";

interface Item {
  readonly id: number;
  readonly url: string;
  readonly state: string;
}

test("UC-09 download starts with the safe file name", async ({ boosty, openPost, worker }) => {
  const player = await openPost();
  const title = (await player.host.locator(".bb-cover-title").textContent()) ?? "";
  const calls = boosty.postCalls.length;
  // Playwright renames saved files; record what the extension asked for instead.
  await worker.evaluate(() => {
    const api = chrome.downloads;
    const original = api.download.bind(api);
    const asked: chrome.downloads.DownloadOptions[] = [];
    (self as unknown as { asked: typeof asked }).asked = asked;
    api.download = (options: chrome.downloads.DownloadOptions) => {
      asked.push(options);
      return original(options);
    };
  });

  await player.host.locator(".bb-download-toggle").click();
  await player.host.locator(".bb-download-item", { hasText: "144p" }).click();
  await expect(player.toasts().filter({ hasText: /Download started/i })).toBeVisible();
  // Fresh links come from the post API right before the download (ADR 009, 8.2).
  expect(boosty.postCalls.length).toBe(calls + 1);

  const search = (): Promise<Item[]> =>
    worker.evaluate(async () =>
      (await chrome.downloads.search({})).map(({ id, url, state }) => ({ id, url, state })),
    );
  await expect.poll(async () => (await search()).length).toBe(1);
  const asked = await worker.evaluate(
    () => (self as unknown as { asked: chrome.downloads.DownloadOptions[] }).asked,
  );
  expect(asked.map((options) => options.filename)).toEqual([downloadFilename(title, "144p")]);
  const [item] = await search();
  expect(item?.url).toBe(asked[0]?.url);
  const url = new URL(item?.url ?? "");
  expect(url.hostname).toMatch(/\.okcdn\.ru$/);
  expect(url.searchParams.get("type")).toBe("4");
  if (item?.state === "in_progress") {
    await worker.evaluate((id) => chrome.downloads.cancel(id), item.id);
  }
});
