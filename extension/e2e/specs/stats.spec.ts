import { expect, test } from "../support/fixtures";
import { readSettings } from "../support/storage";

test("UC-05 stats line is visible and the i key toggles it", async ({ openPost, worker }) => {
  const player = await openPost();
  await player.start();
  await player.playsPast(1);
  const body = player.host.locator(".bb-stats-body");
  await expect(body).toBeVisible();
  await expect(player.host.locator(".bb-stats-ahead")).toContainText(/Buffer \d/);
  await expect(player.host.locator(".bb-health")).not.toBeEmpty();

  await player.press("i");
  await expect(body).toBeHidden();
  await expect(player.host.locator(".bb-stats-toggle")).toHaveAttribute("aria-label", "Show stats");
  await expect.poll(async () => (await readSettings(worker)).showStats).toBe(false);

  await player.press("i");
  await expect(body).toBeVisible();
});
