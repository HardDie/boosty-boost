import type { CdnRequest } from "../support/cdn";
import { expect, test } from "../support/fixtures";

// The post fixture's hosts: `playerUrls` on the main one, `failoverHost` the backup.
const MAIN = "vd549.okcdn.ru";
const BACKUP = "vd363.okcdn.ru";

const isMedia = (request: CdnRequest): boolean =>
  request.kind === "video" || request.kind === "audio";

test.describe("UC-02 backup video server", () => {
  test("main host down: recovery moves to the backup host", async ({ boosty, openPost }) => {
    test.setTimeout(120_000);
    const player = await openPost();
    await player.start();
    await player.playsPast(1);

    boosty.fault = (request) =>
      isMedia(request) && request.url.hostname === MAIN ? "abort" : undefined;
    await player.seek(70);
    await expect(player.toasts().filter({ hasText: `backup server ${BACKUP}` })).toBeVisible({
      timeout: 60_000,
    });
    await player.playsPast(70.5, 60_000);
    const backup = boosty.segments().filter((r) => r.url.hostname === BACKUP);
    expect(backup.length).toBeGreaterThan(0);
    // The backup gets the main host's signed URL unchanged.
    expect(backup[0]?.url.searchParams.get("sig")).toMatch(/^E2E\d+_/);
    expect(boosty.cdn.filter((r) => r.kind === "dash" && r.url.hostname === BACKUP)).not.toEqual(
      [],
    );
  });

  test("the viewer switches the server by hand", async ({ boosty, openPost }) => {
    const player = await openPost();
    await player.start();
    await player.playsPast(1);
    const button = player.host.locator(".bb-server");
    await expect(button).toHaveText("Server: Main");

    await button.click();
    await expect(button).toHaveText("Server: Backup");
    await expect(player.host.locator(".bb-stats-server")).toHaveText("Backup server");
    await expect.poll(() => boosty.cdn.some((r) => r.url.hostname === BACKUP)).toBe(true);
    // Requests sent while the click was on its way may still reach the main host.
    const switched = boosty.cdn.length;
    const position = await player.time();
    await player.playsPast(position + 1);
    expect(boosty.cdn.slice(switched).filter((r) => r.url.hostname === MAIN)).toEqual([]);
  });

  test("a slow main host switches to the backup host", async ({ boosty, openPost }) => {
    test.setTimeout(150_000);
    // Each media answer of the main host takes longer than the media it carries.
    boosty.latency = (request) => (isMedia(request) && request.url.hostname === MAIN ? 7500 : 0);
    const player = await openPost();
    await player.start();
    await expect(player.toasts().filter({ hasText: /^Slow download, switched/ })).toBeVisible({
      timeout: 90_000,
    });
    const position = await player.time();
    await player.playsPast(position + 2, 30_000);
    expect(boosty.segments().filter((r) => r.url.hostname === BACKUP).length).toBeGreaterThan(0);
  });
});
