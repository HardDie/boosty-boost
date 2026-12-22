import { CLIENT_ID, VIDEO_ID } from "../support/boosty";
import { expect, test } from "../support/fixtures";

// ADR 009, items 8 to 10. Real time: the player's clock drives the pings.
test("timecode and client stats pings match the original player", async ({ boosty, openPost }) => {
  const player = await openPost();
  expect(boosty.stats.filter((s) => s.kind === "timecode")).toHaveLength(0);
  const clicked = Date.now();
  await player.start();

  // First play: at once, `0`.
  await expect.poll(() => boosty.timecodes()).toEqual(["0"]);
  const first = boosty.stats.find((s) => s.kind === "timecode");
  expect(first?.method).toBe("PUT");
  expect(first?.path).toBe(`/v1/viewstat/video/${VIDEO_ID}/timecode/`);
  expect((first?.time ?? Infinity) - clicked).toBeLessThan(3_000);
  expect(first?.headers["x-app"]).toBe("web");
  expect(first?.headers["x-from-id"]).toBe(CLIENT_ID);
  expect(first?.headers["authorization"]).toBeUndefined();

  // Client stats: started and resumed, batched as form `data=<JSON>`.
  await expect
    .poll(() => boosty.actions())
    .toEqual(expect.arrayContaining(["VIDEO_STARTED", "VIDEO_RESUMED"]));

  // Passing 10 s: one `10`, nothing else in between.
  await player.playsPast(10.5, 30_000);
  await expect.poll(() => boosty.timecodes()).toEqual(["0", "10"]);
  const ten = boosty.stats.filter((s) => s.kind === "timecode")[1];
  expect((ten?.time ?? 0) - (first?.time ?? 0)).toBeGreaterThan(9_000);

  // Pause: one save after 3 s with the current second (a new one: same seconds are skipped).
  await player.playsPast(12);
  await player.press("k");
  await expect.poll(async () => (await player.state()).paused).toBe(true);
  const second = String(Math.floor(await player.time()));
  await expect.poll(() => boosty.timecodes(), { timeout: 10_000 }).toEqual(["0", "10", second]);
  await expect.poll(() => boosty.actions()).toContain("VIDEO_PAUSED");
});
