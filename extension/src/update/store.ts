import * as v from "valibot";

import type { UpdateCheckResult } from "./check";

export const STORAGE_KEY = "update:lastCheck";

/** The subset of `chrome.storage.StorageArea` we use. */
export interface KeyValueArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const ErrorSchema = v.object({
  kind: v.picklist(["rate-limited", "http-error", "network", "invalid", "bad-current-version"]),
  message: v.string(),
});

const ResultSchema = v.variant("status", [
  v.object({
    status: v.literal("up-to-date"),
    current: v.string(),
    latest: v.optional(v.string()),
    checkedAt: v.number(),
  }),
  v.object({
    status: v.literal("available"),
    current: v.string(),
    latest: v.string(),
    changelog: v.string(),
    releaseUrl: v.string(),
    assetUrl: v.optional(v.string()),
    checksumUrl: v.optional(v.string()),
    checkedAt: v.number(),
  }),
  v.object({
    status: v.literal("error"),
    current: v.string(),
    error: ErrorSchema,
    checkedAt: v.number(),
  }),
]);

/** Caches the last check result in `chrome.storage.local`. */
export interface UpdateStore {
  load(): Promise<UpdateCheckResult | undefined>;
  save(result: UpdateCheckResult): Promise<void>;
}

export function createUpdateStore(area: KeyValueArea): UpdateStore {
  return {
    async load() {
      const items = await area.get(STORAGE_KEY);
      const parsed = v.safeParse(ResultSchema, items[STORAGE_KEY]);
      return parsed.success ? (parsed.output as UpdateCheckResult) : undefined;
    },
    async save(result) {
      await area.set({ [STORAGE_KEY]: result });
    },
  };
}
