import { describe, expect, it } from "vitest";

import { distinctHeights, pickHeight } from "./quality";

describe("pickHeight", () => {
  const heights = [1080, 144, 360, 720];

  it("returns nothing for auto or no heights", () => {
    expect(pickHeight(heights, "auto")).toBeUndefined();
    expect(pickHeight([], 720)).toBeUndefined();
  });

  it("picks the same, else the nearest lower, else the lowest height", () => {
    expect(pickHeight(heights, 720)).toBe(720);
    expect(pickHeight(heights, 1440)).toBe(1080);
    expect(pickHeight(heights, 480)).toBe(360);
    expect(pickHeight(heights, 100)).toBe(144);
  });
});

describe("distinctHeights", () => {
  it("drops duplicates, nulls and zeros and sorts", () => {
    expect(distinctHeights([720, null, 144, 720, 0])).toEqual([144, 720]);
  });
});
