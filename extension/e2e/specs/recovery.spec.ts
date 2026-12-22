import { expect, test } from "../support/fixtures";

const isMedia = (kind: string): boolean => kind === "video" || kind === "audio";

test.describe("UC-02 auto-recover after network loss", () => {
  test("aborted media shows a countdown, then resumes at the same position", async ({
    boosty,
    openPost,
  }) => {
    const player = await openPost();
    await player.start();
    await player.playsPast(1);

    let outage = true;
    boosty.fault = (request) => (outage && isMedia(request.kind) ? "abort" : undefined);
    const overlay = player.overlay();
    await expect(overlay).toBeVisible({ timeout: 30_000 });
    await expect(overlay.locator(".bb-error-summary")).toContainText(/retrying in \d+ s/);
    const position = await player.time();

    outage = false;
    await expect(overlay).toBeHidden({ timeout: 30_000 });
    await player.playsPast(position + 1);
    // Recovery never starts over from the beginning.
    expect(await player.time()).toBeGreaterThan(position);
  });

  test("offline pauses retries; online resumes playback", async ({ context, openPost }) => {
    const player = await openPost();
    await player.start();
    await player.playsPast(1);

    await context.setOffline(true);
    await player.seek(70);
    await expect(player.toasts().filter({ hasText: /offline/i })).toBeVisible();

    await context.setOffline(false);
    await player.playsPast(70.5, 30_000);
  });

  test("a seek during the outage resumes at the seek target", async ({ boosty, openPost }) => {
    const player = await openPost();
    await player.start();
    await player.playsPast(1);

    let outage = true;
    boosty.fault = (request) => (outage && isMedia(request.kind) ? "abort" : undefined);
    await player.seek(70);
    await expect(player.overlay()).toBeVisible({ timeout: 30_000 });

    outage = false;
    await expect(player.overlay()).toBeHidden({ timeout: 30_000 });
    await player.playsPast(70.5);
  });
});

test("expired links: 403 refetches the post and playback continues", async ({
  boosty,
  openPost,
}) => {
  const player = await openPost();
  await player.start();
  await player.playsPast(1);
  expect(boosty.postCalls).toHaveLength(1);

  // Links of the first post API answer expire.
  boosty.expired.add(0);
  await player.seek(70);
  await expect.poll(() => boosty.postCalls.length).toBe(2);
  await player.playsPast(70.5);
  const fresh = boosty.segments().filter((r) => r.url.searchParams.get("sig")?.startsWith("E2E1_"));
  expect(fresh.length).toBeGreaterThan(0);
});
