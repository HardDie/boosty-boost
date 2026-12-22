import { describe, expect, it } from "vitest";

import { getExpiry, isExpired, parsePostUrl, withFailoverHost } from "./url";

const POST_ID = "26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9";

describe("parsePostUrl", () => {
  it.each([
    `https://boosty.to/pixel_devil/posts/${POST_ID}`,
    `https://boosty.to/pixel_devil/posts/${POST_ID}/`,
    `https://boosty.to/pixel_devil/posts/${POST_ID}?share=post_link`,
    `https://boosty.to/pixel_devil/posts/${POST_ID}#comments`,
    `https://boosty.to/pixel_devil/posts/${POST_ID.toUpperCase()}?a=1#b`,
  ])("parses %s", (url) => {
    expect(parsePostUrl(url)).toEqual({ blog: "pixel_devil", postId: POST_ID });
  });

  it("keeps dots and dashes in the blog name", () => {
    expect(parsePostUrl(`https://boosty.to/a.b-c/posts/${POST_ID}`)).toEqual({
      blog: "a.b-c",
      postId: POST_ID,
    });
  });

  it.each([
    "not a url",
    `http://boosty.to/pixel_devil/posts/${POST_ID}`,
    `https://api.boosty.to/pixel_devil/posts/${POST_ID}`,
    `https://boosty.to/pixel_devil/posts/not-a-uuid`,
    `https://boosty.to/pixel_devil/posts/${POST_ID}/comments`,
    `https://boosty.to/pixel_devil`,
    `https://boosty.to/pixel_devil/streams/${POST_ID}`,
    `https://boosty.to//posts/${POST_ID}`,
  ])("rejects %s", (url) => {
    expect(parsePostUrl(url)).toBeNull();
  });
});

describe("getExpiry", () => {
  it("reads the expires query param", () => {
    expect(getExpiry("https://vd1.okcdn.ru/?expires=1798010479990&sig=x")).toBe(1798010479990);
  });

  it("reads the /expires/<ms>/ path form", () => {
    expect(getExpiry("https://vd1.okcdn.ru/expires/1798010479990/srcIp/192.0.2.1/x.ts")).toBe(
      1798010479990,
    );
    expect(getExpiry("https://vd1.okcdn.ru/v/expires/42")).toBe(42);
  });

  it("prefers the query param over the path", () => {
    expect(getExpiry("https://vd1.okcdn.ru/expires/1/?expires=2")).toBe(2);
  });

  it.each([
    "not a url",
    "https://vd1.okcdn.ru/video.m3u8",
    "https://vd1.okcdn.ru/?expires=",
    "https://vd1.okcdn.ru/?expires=12abc",
    "https://vd1.okcdn.ru/expires/abc/x",
  ])("returns null for %s", (url) => {
    expect(getExpiry(url)).toBeNull();
  });
});

describe("isExpired", () => {
  const url = "https://vd1.okcdn.ru/?expires=1000";

  it("is false before the expiry", () => {
    expect(isExpired(url, 999)).toBe(false);
  });

  it("is true at and after the expiry", () => {
    expect(isExpired(url, 1000)).toBe(true);
    expect(isExpired(url, 1001)).toBe(true);
  });

  it("applies the safety margin", () => {
    expect(isExpired(url, 899, 100)).toBe(false);
    expect(isExpired(url, 900, 100)).toBe(true);
  });

  it("is false when the expiry is unknown", () => {
    expect(isExpired("https://vd1.okcdn.ru/video.m3u8", Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});

describe("withFailoverHost", () => {
  const url = "https://vd549.okcdn.ru/video.m3u8?expires=1&sig=FAKE";

  it("swaps the host and keeps path and query", () => {
    expect(withFailoverHost(url, "vd363.okcdn.ru")).toBe(
      "https://vd363.okcdn.ru/video.m3u8?expires=1&sig=FAKE",
    );
  });

  it("trims the host and accepts a port", () => {
    expect(withFailoverHost(url, " vd363.okcdn.ru:8443 ")).toBe(
      "https://vd363.okcdn.ru:8443/video.m3u8?expires=1&sig=FAKE",
    );
  });

  it.each(["", "   ", "evil.example/path", "a@b", "a b", "x?y", "x#y"])(
    "keeps the URL for host %j",
    (host) => {
      expect(withFailoverHost(url, host)).toBe(url);
    },
  );

  it("keeps an invalid URL as is", () => {
    expect(withFailoverHost("not a url", "vd363.okcdn.ru")).toBe("not a url");
  });
});
