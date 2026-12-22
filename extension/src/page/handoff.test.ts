import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { attachShadowVideo, stubMedia, useFixture } from "./__fixtures__/dom";
import { seekOriginal, takeOriginalPosition, validPosition } from "./handoff";
import { findPlayerRoots } from "./selectors";

/** Sets read-only media fields of a jsdom video. */
function fake(
  video: HTMLVideoElement,
  fields: { played?: number; readyState?: number; duration?: number },
): void {
  if (fields.played !== undefined) {
    const length = fields.played;
    Object.defineProperty(video, "played", { configurable: true, get: () => ({ length }) });
  }
  if (fields.readyState !== undefined) {
    const state = fields.readyState;
    Object.defineProperty(video, "readyState", { configurable: true, get: () => state });
  }
  if (fields.duration !== undefined) {
    const duration = fields.duration;
    Object.defineProperty(video, "duration", { configurable: true, get: () => duration });
  }
}

function postPlayer(): { root: HTMLElement; video: HTMLVideoElement } {
  useFixture("post-page.html");
  const video = attachShadowVideo(document);
  const [root] = findPlayerRoots(document);
  if (root === undefined) {
    throw new Error("no player");
  }
  return { root, video };
}

let pause: ReturnType<typeof vi.fn>;

beforeEach(() => {
  ({ pause } = stubMedia());
});

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("validPosition", () => {
  it("keeps finite numbers above 0", () => {
    expect(validPosition(12.5)).toBe(12.5);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, "12", undefined, null])(
    "drops %s",
    (value) => {
      expect(validPosition(value)).toBeUndefined();
    },
  );
});

describe("takeOriginalPosition", () => {
  it("pauses the original and reads its time from the shadow root", () => {
    const { root, video } = postPlayer();
    fake(video, { played: 1 });
    video.currentTime = 33;
    expect(takeOriginalPosition(root)).toBe(33);
    expect(pause).toHaveBeenCalledOnce();
  });

  it("ignores a video that never played", () => {
    const { root, video } = postPlayer();
    fake(video, { played: 0 });
    video.currentTime = 33;
    expect(takeOriginalPosition(root)).toBeUndefined();
    expect(pause).toHaveBeenCalledOnce();
  });

  it("ignores a time of 0", () => {
    const { root, video } = postPlayer();
    fake(video, { played: 1 });
    expect(takeOriginalPosition(root)).toBeUndefined();
  });

  it("ignores a time that is not a number", () => {
    const { root, video } = postPlayer();
    fake(video, { played: 1 });
    Object.defineProperty(video, "currentTime", { configurable: true, get: () => Number.NaN });
    expect(takeOriginalPosition(root)).toBeUndefined();
  });

  it("gives nothing without a shadow root or video", () => {
    useFixture("post-page.html");
    const [root] = findPlayerRoots(document);
    if (root === undefined) {
      throw new Error("no player");
    }
    expect(takeOriginalPosition(root)).toBeUndefined();
    expect(pause).not.toHaveBeenCalled();
  });

  it("never throws on a broken media element", () => {
    const { root, video } = postPlayer();
    Object.defineProperty(video, "played", {
      configurable: true,
      get: () => {
        throw new Error("broken");
      },
    });
    expect(takeOriginalPosition(root)).toBeUndefined();
  });

  it("never throws when walking the DOM fails", () => {
    const root = document.createElement("div");
    vi.spyOn(root, "querySelectorAll").mockImplementation(() => {
      throw new Error("detached");
    });
    expect(takeOriginalPosition(root)).toBeUndefined();
  });
});

describe("seekOriginal", () => {
  it("seeks at once when the metadata is there", () => {
    const { root, video } = postPlayer();
    fake(video, { readyState: 1, duration: 80 });
    seekOriginal(root, 40);
    expect(video.currentTime).toBe(40);
  });

  it("waits for the metadata and never plays", () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play");
    const { root, video } = postPlayer();
    seekOriginal(root, 40);
    expect(video.currentTime).toBe(0);
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.currentTime).toBe(40);
    expect(play).not.toHaveBeenCalled();
  });

  it("cancels a pending seek", () => {
    const { root, video } = postPlayer();
    const cancel = seekOriginal(root, 40);
    cancel();
    video.dispatchEvent(new Event("loadedmetadata"));
    expect(video.currentTime).toBe(0);
  });

  it("does not seek past the end", () => {
    const { root, video } = postPlayer();
    fake(video, { readyState: 1, duration: 30 });
    seekOriginal(root, 40);
    expect(video.currentTime).toBe(0);
  });

  it("does nothing without a video", () => {
    useFixture("post-page.html");
    const [root] = findPlayerRoots(document);
    if (root === undefined) {
      throw new Error("no player");
    }
    expect(() => {
      seekOriginal(root, 40)();
    }).not.toThrow();
  });

  it("never throws when the seek fails", () => {
    const { root, video } = postPlayer();
    fake(video, { readyState: 1, duration: 80 });
    Object.defineProperty(video, "currentTime", {
      configurable: true,
      get: () => 0,
      set: () => {
        throw new Error("broken");
      },
    });
    expect(() => seekOriginal(root, 40)).not.toThrow();
  });
});
