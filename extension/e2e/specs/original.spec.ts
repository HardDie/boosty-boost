import type { Page } from "@playwright/test";

import { expect, test } from "../support/fixtures";

const ORIGINAL = 'div[class*="VideoPlayerContainer-scss--module_root_"]';
const ORIGINAL_VIDEO = "video.original-video";
/** Progressive file of the fake CDN; the shim plays it like Boosty's player would. */
const ORIGINAL_SRC = "https://vd549.okcdn.ru/?type=0&sig=E2E0_01&ct=0&id=19530911582861";

interface OriginalState {
  readonly time: number;
  readonly paused: boolean;
}

function originalState(page: Page): Promise<OriginalState> {
  return page
    .locator(ORIGINAL_VIDEO)
    .evaluate((v: HTMLVideoElement) => ({ time: v.currentTime, paused: v.paused }));
}

/** Marks the page; a reload would drop the mark. */
async function markPage(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.documentElement.dataset["e2eMark"] = "kept";
  });
}

async function expectSamePage(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.dataset["e2eMark"])).toBe("kept");
}

test("UC-08 'Use Boosty player' restores the original player", async ({ openPost, page }) => {
  const player = await openPost();
  await expect(page.locator(ORIGINAL)).toBeHidden();
  await player.start();
  await player.playsPast(1);
  await markPage(page);

  await player.host.locator(".bb-original").click();
  await expect(page.locator("[data-boosty-boost-host]")).toHaveCount(0);
  await expect(page.locator("[data-boosty-boost-hidden]")).toHaveCount(0);
  await expect(page.locator(ORIGINAL)).toBeVisible();
  // The shim's video gets its own sound settings back.
  expect(
    await page.locator("video.original-video").evaluate((v: HTMLVideoElement) => v.muted),
  ).toBe(false);
  await expectSamePage(page);
});

test("UC-14 the popup switch turns the extension off and on without a reload", async ({
  boosty,
  openPopup,
  openPost,
  page,
}) => {
  const player = await openPost();
  await player.start();
  await player.playsPast(1);
  await markPage(page);

  const popup = await openPopup();
  const toggle = popup.locator("#enabled-toggle");
  await expect(toggle).toBeEnabled();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();

  await expect(page.locator("[data-boosty-boost-host]")).toHaveCount(0);
  await expect(page.locator(ORIGINAL)).toBeVisible();
  await expectSamePage(page);
  // Our player is gone, so it loads no more media.
  const loaded = boosty.segments().length;

  await expect(toggle).toBeEnabled();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(player.host.locator(".bb-start")).toBeVisible();
  await expect(page.locator(ORIGINAL)).toBeHidden();
  await expectSamePage(page);
  expect(boosty.segments().length).toBe(loaded);
});

test("UC-08 1a switching players keeps the position both ways", async ({ openPost, page }) => {
  const player = await openPost();
  await player.start();
  await player.playsPast(6);
  await markPage(page);

  // To the original: it starts where ours was.
  const ours = await player.time();
  await player.host.locator(".bb-original").click();
  await expect(page.locator(ORIGINAL)).toBeVisible();
  // Boosty's player feeds its video lazily; the seek waits for the metadata.
  await page.locator(ORIGINAL_VIDEO).evaluate((v: HTMLVideoElement, src) => {
    v.src = src;
  }, ORIGINAL_SRC);
  await expect
    .poll(async () => (await originalState(page)).time, { timeout: 10_000 })
    .toBeGreaterThanOrEqual(ours);
  const handed = await originalState(page);
  expect(handed.time).toBeLessThan(ours + 2);
  // It is not started for the viewer.
  expect(handed.paused).toBe(true);

  // The viewer watches the original somewhere else.
  await page.locator(ORIGINAL_VIDEO).evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    v.currentTime = 40;
    await v.play();
  });
  await expect
    .poll(async () => {
      const s = await originalState(page);
      return !s.paused && s.time > 40.5;
    })
    .toBe(true);

  // Back to ours: the original pauses and ours continues there.
  const button = page.locator("[data-boosty-boost-return] button");
  await expect(button).toHaveText("Use Boosty Boost player");
  const watched = (await originalState(page)).time;
  await button.click();
  await expect(page.locator("[data-boosty-boost-return]")).toHaveCount(0);
  await expect(page.locator(ORIGINAL)).toBeHidden();
  expect((await originalState(page)).paused).toBe(true);
  await expect(player.host.locator(".bb-start")).toBeVisible();
  await player.start();
  await player.playsPast(watched);
  expect(await player.time()).toBeLessThan(watched + 5);
  await expectSamePage(page);
});
