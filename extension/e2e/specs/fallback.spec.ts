import { expect, test } from "../support/fixtures";

// Only manifest or media errors switch the stream; HTTP errors are retried (ADR 010, 2.2).
test.describe("stream fallbacks (ADR 010, 2)", () => {
  test("a broken DASH manifest falls back to HLS", async ({ boosty, openPost }) => {
    boosty.fault = (request) => (request.kind === "dash" ? "corrupt" : undefined);
    const player = await openPost();
    await player.start();
    await player.playsPast(1);
    expect(boosty.cdn.some((r) => r.kind === "hls")).toBe(true);
    expect(boosty.cdn.some((r) => r.kind === "hls-media")).toBe(true);
    for (const request of boosty.segments()) {
      expect(request.range).toBeNull();
    }
  });

  test("broken DASH and HLS manifests fall back to MP4", async ({ boosty, openPost }) => {
    boosty.fault = (request) =>
      request.kind === "dash" || request.kind === "hls" ? "corrupt" : undefined;
    const player = await openPost();
    await player.start();
    await player.playsPast(1);
    const mp4 = boosty.cdn.filter((r) => r.kind === "mp4");
    expect(mp4.length).toBeGreaterThan(0);
    // Auto quality plays the 720p file (ADR 010, 2.3): `high` is type 3.
    expect(mp4[0]?.url.searchParams.get("type")).toBe("3");
  });
});
