import type { Quality } from "../storage/settings";

/**
 * The height to play for a saved quality (UC-07, 2a).
 * The same height, else the nearest lower one, else the lowest.
 * `undefined` for `"auto"` or when there are no heights.
 */
export function pickHeight(heights: readonly number[], quality: Quality): number | undefined {
  if (quality === "auto" || heights.length === 0) {
    return undefined;
  }
  const sorted = [...heights].sort((a, b) => a - b);
  let pick = sorted[0];
  for (const height of sorted) {
    if (height <= quality) {
      pick = height;
    }
  }
  return pick;
}

/** Distinct heights, lowest first. */
export function distinctHeights(heights: readonly (number | null)[]): number[] {
  const set = new Set<number>();
  for (const height of heights) {
    if (height !== null && height > 0) {
      set.add(height);
    }
  }
  return [...set].sort((a, b) => a - b);
}
