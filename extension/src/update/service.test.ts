import { describe, expect, it, vi } from "vitest";

import type { Badge } from "./badge";
import type { UpdateCheckResult } from "./check";
import {
  ALARM_NAME,
  CHECK_PERIOD_MINUTES,
  ensureDailyAlarm,
  restoreBadge,
  runUpdateCheck,
  type AlarmsApi,
  type UpdateServiceDeps,
} from "./service";
import { STORAGE_KEY, createUpdateStore } from "./store";
import { fetchReturning, jsonResponse, memoryArea, releaseJson } from "./testing";

function makeDeps(cached?: UpdateCheckResult) {
  const area = memoryArea(cached === undefined ? {} : { [STORAGE_KEY]: cached });
  const badges: Badge[] = [];
  const deps: UpdateServiceDeps = {
    currentVersion: "1.0.0",
    fetch: fetchReturning(jsonResponse(releaseJson("v1.1.0"))),
    now: () => 5,
    store: createUpdateStore(area),
    setBadge: (badge) => {
      badges.push(badge);
      return Promise.resolve();
    },
  };
  return { deps, area, badges };
}

describe("runUpdateCheck", () => {
  it("checks, caches and sets the badge", async () => {
    const { deps, area, badges } = makeDeps();
    const result = await runUpdateCheck(deps);
    expect(result.status).toBe("available");
    expect(area.data[STORAGE_KEY]).toEqual(result);
    expect(badges.at(-1)?.text).toBe("NEW");
  });
});

describe("restoreBadge", () => {
  const available: UpdateCheckResult = {
    status: "available",
    current: "1.0.0",
    latest: "1.1.0",
    changelog: "",
    releaseUrl: "https://github.com/r",
    checkedAt: 1,
  };

  it("restores the badge from the cache", async () => {
    const { deps, badges } = makeDeps(available);
    await expect(restoreBadge(deps)).resolves.toEqual(available);
    expect(badges).toEqual([expect.objectContaining({ text: "NEW" })]);
  });

  it("ignores a cache from another installed version", async () => {
    const { deps, badges } = makeDeps({ ...available, current: "0.9.0" });
    await expect(restoreBadge(deps)).resolves.toBeUndefined();
    expect(badges).toEqual([expect.objectContaining({ text: "" })]);
  });
});

describe("ensureDailyAlarm", () => {
  function alarms(existing: boolean) {
    const create = vi.fn(() => Promise.resolve());
    const api: AlarmsApi = {
      get: () => Promise.resolve(existing ? { name: ALARM_NAME } : undefined),
      create,
    };
    return { api, create };
  }

  it("creates the alarm once a day", async () => {
    const { api, create } = alarms(false);
    await ensureDailyAlarm(api);
    expect(create).toHaveBeenCalledWith(ALARM_NAME, {
      delayInMinutes: CHECK_PERIOD_MINUTES,
      periodInMinutes: 1440,
    });
  });

  it("keeps an existing alarm", async () => {
    const { api, create } = alarms(true);
    await ensureDailyAlarm(api);
    expect(create).not.toHaveBeenCalled();
  });
});
