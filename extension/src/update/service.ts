import { badgeFor, type Badge } from "./badge";
import { checkForUpdate, type CheckDeps, type UpdateCheckResult } from "./check";
import type { UpdateStore } from "./store";

export const ALARM_NAME = "update-check";
/** Once a day. */
export const CHECK_PERIOD_MINUTES = 24 * 60;

export interface UpdateServiceDeps extends CheckDeps {
  readonly currentVersion: string;
  readonly store: UpdateStore;
  readonly setBadge: (badge: Badge) => Promise<void>;
}

/** Runs one check, caches it and updates the badge. */
export async function runUpdateCheck(deps: UpdateServiceDeps): Promise<UpdateCheckResult> {
  const result = await checkForUpdate(deps.currentVersion, deps);
  await deps.store.save(result);
  await deps.setBadge(badgeFor(result));
  return result;
}

/**
 * Restores the badge from the cache.
 * A cached result for an older installed version is dropped: the user updated.
 */
export async function restoreBadge(
  deps: UpdateServiceDeps,
): Promise<UpdateCheckResult | undefined> {
  const cached = await deps.store.load();
  const fresh = cached?.current === deps.currentVersion ? cached : undefined;
  await deps.setBadge(badgeFor(fresh));
  return fresh;
}

/** The subset of `chrome.alarms` we use. */
export interface AlarmsApi {
  get(name: string): Promise<{ name: string } | undefined>;
  create(name: string, info: { periodInMinutes: number; delayInMinutes: number }): Promise<void>;
}

/** Creates the daily alarm unless it already exists. */
export async function ensureDailyAlarm(alarms: AlarmsApi): Promise<void> {
  const existing = await alarms.get(ALARM_NAME);
  if (existing === undefined) {
    await alarms.create(ALARM_NAME, {
      delayInMinutes: CHECK_PERIOD_MINUTES,
      periodInMinutes: CHECK_PERIOD_MINUTES,
    });
  }
}
