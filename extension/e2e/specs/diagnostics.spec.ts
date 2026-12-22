import { expect, test } from "../support/fixtures";

test("UC-04 Copy details masks sig and srcIp", async ({ boosty, context, openPost, page }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: "https://boosty.to",
  });
  const player = await openPost();
  await player.start();
  await player.playsPast(1);
  // A failing stream puts signed URLs into the error details.
  boosty.fault = (request) => (request.kind === "video" ? 503 : undefined);
  await player.seek(70);
  await expect(player.overlay()).toBeVisible({ timeout: 30_000 });

  await player.press("d");
  const panel = player.host.locator(".bb-diag");
  await expect(panel).toBeVisible();
  await panel.locator(".bb-diag-copy").click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Boosty Boost diagnostics");
  const report = await page.evaluate(() => navigator.clipboard.readText());
  expect(report).toContain("okcdn.ru");
  expect(report).not.toMatch(/sig=(?!\*\*\*)/);
  expect(report).not.toMatch(/srcIp=(?!\*\*\*)/);
  expect(report).not.toContain("E2E0_");
  expect(report).not.toContain("192.0.2.1");

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});
