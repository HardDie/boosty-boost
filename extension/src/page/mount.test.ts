import { beforeEach, describe, expect, it } from "vitest";

import { attachShadowVideo, stubMedia, useFixture } from "./__fixtures__/dom";
import { HIDDEN_ATTRIBUTE, mountReplacement } from "./mount";
import { HOST_ATTRIBUTE } from "./selectors";

function container(): HTMLElement {
  const el = document.querySelector<HTMLElement>(
    '[class*="VideoPlayerContainer-scss--module_root_"]',
  );
  if (el === null) {
    throw new Error("no player");
  }
  return el;
}

describe("mountReplacement", () => {
  let media: ReturnType<typeof stubMedia>;

  beforeEach(() => {
    media = stubMedia();
    useFixture("post-page.html");
  });

  it("hides the original and puts an open shadow host after it", () => {
    const original = container();
    const mount = mountReplacement(original);
    expect(original.style.getPropertyValue("display")).toBe("none");
    expect(original.style.getPropertyPriority("display")).toBe("important");
    expect(original.hasAttribute(HIDDEN_ATTRIBUTE)).toBe(true);
    expect(original.nextElementSibling).toBe(mount.host);
    expect(mount.host.hasAttribute(HOST_ATTRIBUTE)).toBe(true);
    expect(mount.host.shadowRoot).toBe(mount.shadow);
    expect(mount.shadow.mode).toBe("open");
    expect(mount.isRestored()).toBe(false);
  });

  it("stops the original video", () => {
    const video = attachShadowVideo(container());
    mountReplacement(container());
    expect(media.pause).toHaveBeenCalled();
    expect(video.muted).toBe(true);
  });

  it("restores the original exactly", () => {
    const original = container();
    const before = original.outerHTML;
    const video = attachShadowVideo(original);
    const mount = mountReplacement(original);
    mount.restore();
    mount.restore();
    expect(mount.isRestored()).toBe(true);
    expect(mount.host.isConnected).toBe(false);
    expect(original.outerHTML).toBe(before);
    expect(video.muted).toBe(false);
  });

  it("keeps an inline display value set by the site", () => {
    const original = container();
    original.style.setProperty("display", "flex");
    original.style.setProperty("color", "red");
    mountReplacement(original).restore();
    expect(original.style.getPropertyValue("display")).toBe("flex");
    expect(original.style.getPropertyValue("color")).toBe("red");
  });
});
