import type { Page } from "@playwright/test";

import { expect, test } from "../support/fixtures";

const ORIGINAL = 'div[class*="VideoPlayerContainer-scss--module_root_"]';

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
