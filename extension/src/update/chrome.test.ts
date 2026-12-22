import { describe, expect, it, vi } from "vitest";

import { createPopupDeps, createServiceDeps, type ChromeApi } from "./chrome";
import { unavailableHelper } from "./helper";
import { STORAGE_KEY } from "./store";
import { fetchReturning, jsonResponse, memoryArea, releaseJson } from "./testing";

function fakeApi() {
  const area = memoryArea();
  const api = {
    runtime: { getManifest: () => ({ version: "1.0.0" }), reload: vi.fn() },
    storage: { local: area },
    action: {
      setBadgeText: vi.fn(() => Promise.resolve()),
      setBadgeBackgroundColor: vi.fn(() => Promise.resolve()),
    },
    alarms: { get: () => Promise.resolve(undefined), create: () => Promise.resolve() },
    downloads: { download: vi.fn(() => Promise.resolve(1)) },
    tabs: { create: vi.fn(() => Promise.resolve({})) },
  } satisfies ChromeApi;
  return { api, area };
}

const env = { fetch: fetchReturning(jsonResponse(releaseJson("v1.1.0"))), now: () => 7 };

describe("createServiceDeps", () => {
  it("reads the manifest version and sets the badge", async () => {
    const { api } = fakeApi();
    const deps = createServiceDeps(api, env);
    expect(deps.currentVersion).toBe("1.0.0");
    expect(deps.now()).toBe(7);
    await deps.setBadge({ text: "NEW", color: "#000" });
    expect(api.action.setBadgeBackgroundColor).toHaveBeenCalledWith({ color: "#000" });
    expect(api.action.setBadgeText).toHaveBeenCalledWith({ text: "NEW" });
  });
});

describe("createPopupDeps", () => {
  it("wires chrome APIs", async () => {
    const { api, area } = fakeApi();
    const deps = createPopupDeps(api, env, unavailableHelper);
    expect(deps.helper).toBe(unavailableHelper);
    await expect(deps.loadCached()).resolves.toBeUndefined();

    const result = await deps.checkNow();
    expect(result.status).toBe("available");
    expect(area.data[STORAGE_KEY]).toEqual(result);
    await expect(deps.loadCached()).resolves.toEqual(result);

    await deps.download("https://github.com/a.zip");
    expect(api.downloads.download).toHaveBeenCalledWith({ url: "https://github.com/a.zip" });
    await deps.openTab("chrome://extensions");
    expect(api.tabs.create).toHaveBeenCalledWith({ url: "chrome://extensions" });
    deps.reload();
    expect(api.runtime.reload).toHaveBeenCalled();
  });
});
