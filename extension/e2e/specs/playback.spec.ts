import { FEED_URL, POST_ID, SECOND_POST_ID } from "../support/boosty";
import { expect, test } from "../support/fixtures";

test.describe("UC-01 watch video", () => {
  test("plays DASH after play with bytes= ranges and no Range header", async ({
    boosty,
    openPost,
  }) => {
    const player = await openPost();
    // Nothing loads before the viewer presses play (ADR 010, 5).
    expect(boosty.cdn).toHaveLength(0);
    await player.start();
    await player.playsPast(2);

    expect(boosty.cdn[0]?.kind).toBe("dash");
    const segments = boosty.segments();
    expect(segments.length).toBeGreaterThan(2);
    for (const request of segments) {
      expect(request.bytes, request.url.href).toMatch(/^\d+-\d*$/);
      expect(request.range).toBeNull();
      expect(request.cookie).toBe(false);
      expect(request.method).toBe("GET");
      // Signed params stay as the post API gave them (ADR 010, 3.2).
      expect(request.url.searchParams.get("sig")).toBe("E2E0_02");
    }
    expect(new Set(segments.map((r) => r.kind))).toEqual(new Set(["video", "audio"]));
  });
});

test("feed: every video post gets our player", async ({ boosty, page, worker }) => {
  expect(worker.url()).toContain("chrome-extension://");
  await page.goto(FEED_URL);
  await expect(page.locator("[data-boosty-boost-host] .bb-start")).toHaveCount(2);
  expect(new Set(boosty.postCalls)).toEqual(new Set([POST_ID, SECOND_POST_ID]));
});
