import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG, backoffDelay, createConfig } from "./config";

describe("createConfig", () => {
  it("returns the defaults without overrides", () => {
    expect(createConfig()).toEqual(DEFAULT_CONFIG);
  });

  it("replaces only the given values", () => {
    const config = createConfig({ maxAttempts: 3 });
    expect(config.maxAttempts).toBe(3);
    expect(config.baseDelayMs).toBe(DEFAULT_CONFIG.baseDelayMs);
  });
});

describe("backoffDelay", () => {
  const config = createConfig({ baseDelayMs: 1000, maxDelayMs: 30_000, jitter: 0.2 });

  it.each([
    // attempt, random, expected
    [1, 0.5, 1000],
    [2, 0.5, 2000],
    [3, 0.5, 4000],
    [4, 0.5, 8000],
    [5, 0.5, 16_000],
    [6, 0.5, 30_000],
    [20, 0.5, 30_000],
    [0, 0.5, 1000],
    [1, 0, 800],
    [1, 0.999_999, 1200],
    [3, 0, 3200],
    [6, 0.999_999, 30_000],
    [6, 0, 24_000],
  ])("attempt %i with random %f -> %i ms", (attempt, random, expected) => {
    expect(backoffDelay(attempt, config, () => random)).toBe(expected);
  });

  it("never goes below zero with a jitter above 1", () => {
    const wild = createConfig({ jitter: 2 });
    expect(backoffDelay(1, wild, () => 0)).toBe(0);
  });
});
