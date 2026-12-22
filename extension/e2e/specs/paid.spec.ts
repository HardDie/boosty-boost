import { BLOG, FAKE_TOKEN, POST_URL } from "../support/boosty";
import { expect, test } from "../support/fixtures";

const ORIGINAL = 'div[class*="VideoPlayerContainer-scss--module_root_"]';

// Roadmap step 26: the API gives links only with the viewer's token.
test.describe("UC-01 paid post", () => {
  test.beforeEach(({ boosty }) => {
    boosty.paidToken = FAKE_TOKEN;
  });

  test("plays for a subscriber with the token of the auth cookie", async ({
    boosty,
    context,
    openPost,
  }) => {
    await context.addCookies([
      {
        name: "auth",
        value: encodeURIComponent(
          JSON.stringify({ accessToken: FAKE_TOKEN, refreshToken: "e2e-refresh", expiresAt: 1 }),
        ),
        url: "https://boosty.to",
      },
    ]);
    const player = await openPost();
    await player.start();
    await player.playsPast(1);

    expect(boosty.postAuth).toEqual([`Bearer ${FAKE_TOKEN}`]);
    // The CDN never gets the token or cookies (ADR 009).
    expect(boosty.cdn.length).toBeGreaterThan(0);
    for (const request of boosty.cdn) {
      expect(request.authorization, request.url.href).toBe(false);
      expect(request.cookie, request.url.href).toBe(false);
    }
    // Client stats never carry it, as in the original.
    await expect.poll(() => boosty.actions()).toContain("VIDEO_STARTED");
    for (const stat of boosty.stats.filter((s) => s.kind === "client-info")) {
      expect(stat.headers["authorization"]).toBeUndefined();
    }
  });

  test("without access Boosty's player stays, with no error box", async ({
    boosty,
    page,
    worker,
  }) => {
    expect(worker.url()).toContain("chrome-extension://");
    await page.goto(POST_URL);
    await expect.poll(() => boosty.postCalls.length).toBe(1);
    await expect(page.locator(`${ORIGINAL}[data-boosty-boost-kept="no-access"]`)).toBeVisible();
    await expect(page.locator("[data-boosty-boost-host]")).toHaveCount(0);
    await expect(page.locator("[data-boosty-boost-hidden]")).toHaveCount(0);
    await expect(page.locator("[data-boosty-boost-return]")).toHaveCount(0);
    expect(boosty.postAuth).toEqual([undefined]);
    expect(boosty.cdn).toHaveLength(0);
    expect(page.url()).toContain(BLOG);
  });
});
