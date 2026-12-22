import { type CdnRequest, type Fault, fragmentsIn, trackOf } from "../support/cdn";
import { expect, test } from "../support/fixtures";

/** Corrupts every video fragment that starts within 0.5 s of `at`, in every quality. */
function corruptAt(at: number): (request: CdnRequest) => Fault | undefined {
  return (request) => {
    const track = request.kind === "video" ? trackOf(request) : undefined;
    const [from, to] = (request.bytes ?? "").split("-").map(Number);
    if (track === undefined || from === undefined || to === undefined) {
      return undefined;
    }
    const broken = fragmentsIn(track, from, to).some((f) => Math.abs(f.startTime - at) < 0.5);
    return broken ? "corrupt" : undefined;
  };
}

test.describe("UC-03 skip broken segments", () => {
  test("a broken segment at the play position is skipped and playback goes on", async ({
    boosty,
    openPost,
  }) => {
    // The first video fragment (0.2 to 4.2 s) is broken.
    boosty.fault = corruptAt(0.2);
    const player = await openPost();
    await player.start();
    await expect(player.toasts().filter({ hasText: /Skipped a broken part/ })).toBeVisible();
    await player.playsPast(6.5);
    await expect(player.overlay()).toBeHidden();
  });

  // Known bug (roadmap step 17 report): an append error of a fragment far
  // ahead in the buffer is blamed on the play position, so the ladder skips
  // good video in 6 s steps and gives up after 10 recoveries.
  test.fixme("a broken segment ahead in the buffer is skipped when reached", async ({
    boosty,
    openPost,
  }) => {
    boosty.fault = corruptAt(20.2);
    const player = await openPost();
    await player.start();
    await player.playsPast(25, 45_000);
  });
});
