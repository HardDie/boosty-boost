import { beforeEach, describe, expect, it } from "vitest";

import {
  FEED_URL,
  POST_ID,
  POST_URL,
  SECOND_POST_ID,
  SECOND_VIDEO_ID,
  VIDEO_ID,
  useFixture,
} from "./__fixtures__/dom";
import {
  blogFromPageUrl,
  findPlayerRoots,
  HOST_ATTRIBUTE,
  resolvePlayer,
  sameTarget,
  videoIdOf,
} from "./selectors";

function onlyPlayer(): HTMLElement {
  const [player] = findPlayerRoots(document);
  if (player === undefined) {
    throw new Error("no player");
  }
  return player;
}

describe("findPlayerRoots", () => {
  it("finds the loaded player of a post page", () => {
    useFixture("post-page.html");
    const roots = findPlayerRoots(document);
    expect(roots).toHaveLength(1);
    expect(roots[0]?.querySelector("vk-video-player")).not.toBeNull();
  });

  it("finds one root per feed video, not the inner preview nodes", () => {
    useFixture("feed.html");
    expect(findPlayerRoots(document)).toHaveLength(2);
  });

  it("skips players inside our own host", () => {
    useFixture("post-page.html");
    const host = document.createElement("div");
    host.setAttribute(HOST_ATTRIBUTE, "");
    host.append(onlyPlayer().cloneNode(true));
    document.body.append(host);
    expect(findPlayerRoots(document)).toHaveLength(1);
  });
});

describe("videoIdOf", () => {
  beforeEach(() => {
    useFixture("post-page.html");
  });

  it("reads the block id from the video wrapper", () => {
    expect(videoIdOf(onlyPlayer())).toBe(VIDEO_ID);
  });

  it("lower-cases the id", () => {
    const player = onlyPlayer();
    const block = player.closest("[id]");
    block?.setAttribute("id", `video-${VIDEO_ID.toUpperCase()}`);
    expect(videoIdOf(player)).toBe(VIDEO_ID);
  });

  it("ignores a wrapper id that is not a UUID", () => {
    const player = onlyPlayer();
    player.closest("[id]")?.setAttribute("id", "video-player");
    expect(videoIdOf(player)).toBeUndefined();
  });

  it("returns undefined without a wrapper", () => {
    const player = onlyPlayer();
    player.closest("[id]")?.removeAttribute("id");
    expect(videoIdOf(player)).toBeUndefined();
  });
});

describe("blogFromPageUrl", () => {
  it.each([
    ["https://boosty.to/pixel_devil", "pixel_devil"],
    ["https://boosty.to/pixel_devil/posts/x?y=1", "pixel_devil"],
    ["https://boosty.to/a.b-c", "a.b-c"],
  ])("reads %s", (url, blog) => {
    expect(blogFromPageUrl(url)).toBe(blog);
  });

  it.each([
    "https://boosty.to/",
    "https://boosty.to/app/settings",
    "https://boosty.to/%20x",
    "https://example.com/pixel_devil",
    "not a url",
  ])("rejects %s", (url) => {
    expect(blogFromPageUrl(url)).toBeUndefined();
  });
});

describe("resolvePlayer", () => {
  it("maps a post page player to blog, post and video", () => {
    useFixture("post-page.html");
    expect(resolvePlayer(onlyPlayer(), POST_URL)).toEqual({
      blog: "pixel_devil",
      postId: POST_ID,
      videoId: VIDEO_ID,
    });
  });

  it("maps each feed player through its post link", () => {
    useFixture("feed.html");
    const targets = findPlayerRoots(document).map((p) => resolvePlayer(p, FEED_URL));
    expect(targets).toEqual([
      { blog: "pixel_devil", postId: POST_ID, videoId: VIDEO_ID },
      { blog: "pixel_devil", postId: SECOND_POST_ID, videoId: SECOND_VIDEO_ID },
    ]);
  });

  it("prefers the post link blog over the page URL", () => {
    useFixture("feed.html");
    expect(resolvePlayer(onlyPlayer(), "https://boosty.to/other_blog")?.blog).toBe("pixel_devil");
  });

  it("skips links to other posts and broken links", () => {
    useFixture("feed.html");
    const player = onlyPlayer();
    const header = player.closest("[data-post-id]")?.querySelector("a");
    header?.setAttribute("href", `/someone/posts/${SECOND_POST_ID}`);
    const broken = document.createElement("a");
    broken.setAttribute("href", "http://[bad/posts/");
    header?.before(broken);
    expect(resolvePlayer(player, FEED_URL)).toEqual({
      blog: "pixel_devil",
      postId: POST_ID,
      videoId: VIDEO_ID,
    });
  });

  it("falls back to the page URL without a post element", () => {
    document.body.innerHTML = '<div class="VideoPlayerContainer-scss--module_root_X"></div>';
    expect(resolvePlayer(onlyPlayer(), POST_URL)).toEqual({ blog: "pixel_devil", postId: POST_ID });
  });

  it("uses the page URL when data-post-id is missing on a post page", () => {
    useFixture("post-page.html");
    const player = onlyPlayer();
    player.closest("[data-post-id]")?.removeAttribute("data-post-id");
    document.querySelector("#comments")?.remove();
    expect(resolvePlayer(player, POST_URL)?.postId).toBe(POST_ID);
  });

  it("returns null when nothing tells the post", () => {
    document.body.innerHTML = '<div class="VideoPlayerContainer-scss--module_root_X"></div>';
    expect(resolvePlayer(onlyPlayer(), "https://boosty.to/")).toBeNull();
  });

  it("returns null when the page post differs from data-post-id", () => {
    useFixture("post-page.html");
    document.querySelector("#comments")?.remove();
    const other = `https://boosty.to/app/posts/${SECOND_POST_ID}`;
    expect(resolvePlayer(onlyPlayer(), other)).toBeNull();
  });
});

describe("sameTarget", () => {
  it("compares every field", () => {
    const a = { blog: "b", postId: "p", videoId: "v" };
    expect(sameTarget(a, { ...a })).toBe(true);
    expect(sameTarget(a, { blog: "b", postId: "p" })).toBe(false);
    expect(sameTarget(a, { ...a, blog: "c" })).toBe(false);
    expect(sameTarget(a, { ...a, postId: "q" })).toBe(false);
  });
});
