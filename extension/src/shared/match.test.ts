import { describe, expect, it } from "vitest";

import { BOOSTY_HOST, isBoostyUrl } from "./match";

describe("isBoostyUrl", () => {
  it.each([
    ["https://boosty.to/", true],
    ["https://boosty.to/pixel_devil/posts/26c93455", true],
    ["http://boosty.to/", false],
    ["https://api.boosty.to/v1/blog", false],
    ["https://evilboosty.to/", false],
    ["https://boosty.to.example.com/", false],
    ["not a url", false],
    ["", false],
  ])("%s -> %s", (url, expected) => {
    expect(isBoostyUrl(url)).toBe(expected);
  });

  it("exposes the host name", () => {
    expect(BOOSTY_HOST).toBe("boosty.to");
  });
});
