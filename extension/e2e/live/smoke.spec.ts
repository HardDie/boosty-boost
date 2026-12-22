import { POST_URL } from "../support/boosty";
import { expect, launchExtension, PlayerView, test } from "../support/fixtures";

// Opt-in smoke test against the real site: `mise run ext:e2e:live`.
// Never in CI; it needs network and may meet a captcha.
test.skip(process.env["E2E_LIVE"] !== "1", "set E2E_LIVE=1 to run against boosty.to");

// eslint-disable-next-line no-empty-pattern -- Playwright needs the object pattern
test("live: the test post plays with bytes= ranges", async ({}, testInfo) => {
  testInfo.setTimeout(90_000);
  const { context, close } = await launchExtension(false);
  try {
    const page = await context.newPage();
    const media: { bytes: string | null; range: string | undefined }[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.hostname.endsWith(".okcdn.ru") && /^1[12]$/.test(url.searchParams.get("ct") ?? "")) {
        media.push({ bytes: url.searchParams.get("bytes"), range: request.headers()["range"] });
      }
    });
    await page.goto(POST_URL, { waitUntil: "domcontentloaded" });
    const player = new PlayerView(page);
    const cover = player.host.locator(".bb-start");
    await expect(cover.or(page.getByText(/captcha/i))).toBeVisible({ timeout: 30_000 });
    test.skip(!(await cover.isVisible()), "boosty.to asked for a captcha");

    await player.start();
    await player.playsPast(3, 45_000);
    expect(media.length).toBeGreaterThan(0);
    for (const request of media) {
      expect(request.bytes).toMatch(/^\d+-\d*$/);
      expect(request.range).toBeUndefined();
    }
  } finally {
    await close();
  }
});
