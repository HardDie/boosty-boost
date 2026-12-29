import { VIDEO_ID } from "../support/boosty";
import { expect, test } from "../support/fixtures";
import { readSettings, readStorage } from "../support/storage";

interface Positions {
  readonly entries?: Record<string, { position: number }>;
}

test("UC-06 resumes at the saved position after a reload", async ({ openPost, page, worker }) => {
  let player = await openPost();
  await player.start();
  await player.playsPast(1);
  await player.seek(20);
  await player.playsPast(21);
  await player.press("k");
  await expect.poll(async () => (await player.state()).paused).toBe(true);
  const paused = await player.time();
  await expect
    .poll(
      async () =>
        ((await readStorage(worker, "watchPositions")) as Positions | undefined)?.entries?.[
          VIDEO_ID
        ]?.position,
    )
    .toBeCloseTo(paused, 0);

  await page.reload();
  player = await openPost();
  await player.start();
  await player.playsPast(paused);
  // It started at the saved spot, not at 0 and not far after it.
  expect(await player.time()).toBeLessThan(paused + 5);
});

test("UC-07 speed and quality persist across a reload", async ({ openPost, page, worker }) => {
  let player = await openPost();
  await player.start();
  await player.playsPast(1);

  await player.press("Shift+Period");
  await player.press("Shift+Period");
  await expect.poll(async () => (await player.state()).rate).toBe(1.5);

  await player.box.hover();
  await player.host.locator(".shaka-overflow-menu-button").click();
  await player.host.locator(".shaka-resolution-button").click();
  await player.host.locator(".shaka-resolutions button", { hasText: "144p" }).click();
  await expect.poll(async () => (await player.state()).height).toBe(144);
  await expect.poll(async () => (await readSettings(worker)).quality).toBe(144);
  expect((await readSettings(worker)).playbackRate).toBe(1.5);

  await page.reload();
  player = await openPost();
  await player.start();
  await player.playsPast(0.5);
  expect((await player.state()).rate).toBe(1.5);
  expect((await player.state()).height).toBe(144);
});

test("UC-07 space plays and pauses after a mouse click on fullscreen", async ({
  openPost,
  page,
}) => {
  const player = await openPost();
  await player.start();
  await player.playsPast(1);
  const isFullscreen = (): Promise<boolean> =>
    page.evaluate(() => document.fullscreenElement !== null);

  await player.box.hover();
  const button = player.host.locator(".shaka-fullscreen-button");
  await button.click();
  await expect.poll(isFullscreen).toBe(true);
  await expect(button).toBeFocused();

  await page.keyboard.press("Space");
  await expect.poll(async () => (await player.state()).paused).toBe(true);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await player.state()).paused).toBe(false);
  expect(await isFullscreen()).toBe(true);
});

test("UC-07 the F key toggles fullscreen on a Russian layout", async ({ openPost, page }) => {
  const player = await openPost();
  await player.start();
  const isFullscreen = (): Promise<boolean> =>
    page.evaluate(() => document.fullscreenElement !== null);
  const cdp = await page.context().newCDPSession(page);
  const pressF = async (): Promise<void> => {
    const key = { key: "а", code: "KeyF", windowsVirtualKeyCode: 70 };
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "а", ...key });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  };

  await player.box.focus();
  await pressF();
  await expect.poll(isFullscreen).toBe(true);
  await pressF();
  await expect.poll(isFullscreen).toBe(false);
});
