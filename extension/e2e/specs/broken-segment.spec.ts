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

  // Roadmap step 22: the append error comes up to 60 s early; only that range is skipped.
  test("a broken segment ahead in the buffer is skipped when reached", async ({
    boosty,
    openPost,
  }) => {
    boosty.fault = corruptAt(20.2);
    const player = await openPost();
    await player.start();
    const skipped = player.toasts().filter({ hasText: /Skipped a broken part/ });
    // Good video before the broken part plays; nothing is skipped early.
    await player.playsPast(15, 30_000);
    await expect(skipped).toHaveCount(0);
    await expect(skipped).toHaveText(/0:20 to 0:24/, { timeout: 15_000 });
    await player.playsPast(25, 15_000);
    await expect(player.overlay()).toBeHidden();
  });
});
