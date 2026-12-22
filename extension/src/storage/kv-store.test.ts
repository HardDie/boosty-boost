import { beforeEach, describe, expect, it } from "vitest";
import { fakeBrowser } from "wxt/testing/fake-browser";

import { createChromeLocalStore, createMemoryStore, type StorageAreaLike } from "./kv-store";

describe("createChromeLocalStore", () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it("uses browser.storage.local by default", async () => {
    const store = createChromeLocalStore();
    expect(await store.get("a")).toBeUndefined();
    await store.set("a", { x: 1 });
    expect(await store.get("a")).toEqual({ x: 1 });
    expect(await fakeBrowser.storage.local.get("a")).toEqual({ a: { x: 1 } });
    await store.remove("a");
    expect(await store.get("a")).toBeUndefined();
  });

  it("resolves the area lazily, on each call", async () => {
    let calls = 0;
    const area: StorageAreaLike = {
      get: (key) => Promise.resolve({ [key]: 42 }),
      set: () => Promise.resolve(),
      remove: () => Promise.resolve(),
    };
    const store = createChromeLocalStore(() => {
      calls++;
      return area;
    });
    expect(calls).toBe(0);
    expect(await store.get("k")).toBe(42);
    await store.set("k", 1);
    await store.remove("k");
    expect(calls).toBe(3);
  });

  it("passes storage errors to the caller", async () => {
    const store = createChromeLocalStore(() => ({
      get: () => Promise.reject(new Error("quota")),
      set: () => Promise.reject(new Error("quota")),
      remove: () => Promise.reject(new Error("quota")),
    }));
    await expect(store.get("k")).rejects.toThrow("quota");
    await expect(store.set("k", 1)).rejects.toThrow("quota");
    await expect(store.remove("k")).rejects.toThrow("quota");
  });
});

describe("createMemoryStore", () => {
  it("stores, reads and removes values", async () => {
    const store = createMemoryStore();
    expect(await store.get("a")).toBeUndefined();
    await store.set("a", [1, 2]);
    expect(await store.get("a")).toEqual([1, 2]);
    await store.remove("a");
    expect(await store.get("a")).toBeUndefined();
    await store.remove("missing");
  });

  it("starts from initial values", async () => {
    const store = createMemoryStore({ a: 1, b: undefined });
    expect(await store.get("a")).toBe(1);
    expect(store.snapshot()).toEqual({ a: 1 });
  });

  it("copies values like real storage does", async () => {
    const store = createMemoryStore();
    const value = { n: 1 };
    await store.set("a", value);
    value.n = 2;
    const read = (await store.get("a")) as { n: number };
    expect(read.n).toBe(1);
    read.n = 3;
    expect(store.snapshot()).toEqual({ a: { n: 1 } });
  });

  it("treats setting undefined as removal", async () => {
    const store = createMemoryStore({ a: 1 });
    await store.set("a", undefined);
    expect(store.snapshot()).toEqual({});
  });
});
