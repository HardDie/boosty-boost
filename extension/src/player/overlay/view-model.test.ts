import { describe, expect, it } from "vitest";

import { showError } from "./fixtures";
import { liveSummary, overlayModel, remainingMs, viewFor } from "./view-model";

const RETRY = showError({ details: { retryInMs: 4000, attempt: 3, maxAttempts: 10 } });

describe("viewFor", () => {
  it("uses the overlay while a retry timer runs or after giving up", () => {
    expect(viewFor(RETRY)).toBe("overlay");
    expect(viewFor(showError({ fatal: true, nextStep: "giveUp" }))).toBe("overlay");
  });

  it("uses a toast when playback goes on", () => {
    expect(viewFor(showError({ kind: "media", nextStep: "skipSegment" }))).toBe("toast");
    expect(viewFor(showError({ kind: "offline", nextStep: "waitForNetwork" }))).toBe("toast");
  });
});

describe("remainingMs", () => {
  it("counts down to zero", () => {
    expect(remainingMs(RETRY, 1000, 1000)).toBe(4000);
    expect(remainingMs(RETRY, 1000, 3500)).toBe(1500);
    expect(remainingMs(RETRY, 1000, 9000)).toBe(0);
  });

  it("is undefined without a timer", () => {
    expect(remainingMs(showError(), 0, 0)).toBeUndefined();
  });
});

describe("liveSummary", () => {
  it("shows the seconds left, then retrying now", () => {
    expect(liveSummary(RETRY, 0, 0)).toBe("Network lost, retrying in 4 s (attempt 3 of 10)");
    expect(liveSummary(RETRY, 0, 1200)).toBe("Network lost, retrying in 3 s (attempt 3 of 10)");
    expect(liveSummary(RETRY, 0, 4000)).toBe("Network lost, retrying now (attempt 3 of 10)");
  });

  it("keeps the summary without a timer", () => {
    const action = showError({ kind: "media", nextStep: "skipSegment", details: { skipTo: 90 } });
    expect(liveSummary(action, 0, 5000)).toBe(action.summary);
  });
});

describe("overlayModel", () => {
  it("lists the details and the next tick", () => {
    const action = showError({
      kind: "expiredLink",
      nextStep: "refreshLinks",
      details: {
        retryInMs: 2500,
        httpStatus: 403,
        host: "vd1.okcdn.ru",
        segment: { index: 12, start: 72, duration: 6 },
      },
    });
    const model = overlayModel(action, 0, 0);
    expect(model.title).toBe("Playback interrupted");
    expect(model.fatal).toBe(false);
    expect(model.details).toEqual(
      expect.arrayContaining([
        "Kind: expiredLink",
        "HTTP status: 403",
        "Host: vd1.okcdn.ru",
        "Segment: #12 at 1:12 (6 s)",
        "Position: 1:23",
        "Next step: refresh links",
      ]),
    );
    expect(model.nextTickMs).toBe(500);
    expect(overlayModel(action, 0, 500).nextTickMs).toBe(1000);
    expect(overlayModel(action, 0, 2500).nextTickMs).toBeUndefined();
  });

  it("marks a fatal error as final", () => {
    const model = overlayModel(showError({ fatal: true, nextStep: "giveUp" }), 0, 0);
    expect(model.title).toBe("Playback stopped");
    expect(model.fatal).toBe(true);
    expect(model.nextTickMs).toBeUndefined();
  });
});
