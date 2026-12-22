import { describe, expect, it } from "vitest";

import { badgeFor, BADGE_COLOR } from "./badge";
import type { UpdateCheckResult } from "./check";
import { STORAGE_KEY, createUpdateStore } from "./store";
import { memoryArea } from "./testing";

const available: UpdateCheckResult = {
  status: "available",
  current: "1.0.0",
  latest: "1.1.0",
  changelog: "notes",
  releaseUrl: "https://github.com/r",
  assetUrl: "https://github.com/a.zip",
  checkedAt: 1,
};

describe("createUpdateStore", () => {
  it("round-trips a result", async () => {
    const area = memoryArea();
    const store = createUpdateStore(area);
    await store.save(available);
    expect(area.data[STORAGE_KEY]).toEqual(available);
    await expect(store.load()).resolves.toEqual(available);
  });

  it.each<UpdateCheckResult>([
    { status: "up-to-date", current: "1.0.0", checkedAt: 2 },
    {
      status: "error",
      current: "1.0.0",
      error: { kind: "network", message: "offline" },
      checkedAt: 3,
    },
  ])("loads $status", async (result) => {
    const store = createUpdateStore(memoryArea({ [STORAGE_KEY]: result }));
    await expect(store.load()).resolves.toEqual(result);
  });

  it("returns undefined when empty", async () => {
    await expect(createUpdateStore(memoryArea()).load()).resolves.toBeUndefined();
  });

  it("drops a malformed cache", async () => {
    const store = createUpdateStore(memoryArea({ [STORAGE_KEY]: { status: "weird" } }));
    await expect(store.load()).resolves.toBeUndefined();
  });
});

describe("badgeFor", () => {
  it("shows NEW for an available update", () => {
    expect(badgeFor(available)).toEqual({ text: "NEW", color: BADGE_COLOR });
  });

  it.each<UpdateCheckResult | undefined>([
    undefined,
    { status: "up-to-date", current: "1.0.0", checkedAt: 1 },
    { status: "error", current: "1.0.0", error: { kind: "network", message: "x" }, checkedAt: 1 },
  ])("is empty otherwise (%#)", (result) => {
    expect(badgeFor(result).text).toBe("");
  });
});
