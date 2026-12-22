// Thin adapters from the chrome.* APIs to the pure update modules.
import type { Badge } from "./badge";
import type { FetchFn } from "./github";
import type { PopupDeps } from "./popup";
import type { AlarmsApi, UpdateServiceDeps } from "./service";
import { runUpdateCheck } from "./service";
import { createUpdateStore, type KeyValueArea } from "./store";
import type { HelperClient } from "./helper";

/** The parts of `chrome.*` (WXT `browser`) that updates use. */
export interface ChromeApi {
  readonly runtime: {
    getManifest(): { version: string };
    reload(): void;
  };
  readonly storage: { readonly local: KeyValueArea };
  readonly action: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  };
  readonly alarms: AlarmsApi;
  readonly downloads: {
    download(options: { url: string; saveAs?: boolean }): Promise<number>;
  };
  readonly tabs: {
    create(properties: { url: string }): Promise<unknown>;
  };
}

export interface Environment {
  readonly fetch: FetchFn;
  readonly now: () => number;
}

export function createServiceDeps(api: ChromeApi, env: Environment): UpdateServiceDeps {
  return {
    currentVersion: api.runtime.getManifest().version,
    fetch: env.fetch,
    now: env.now,
    store: createUpdateStore(api.storage.local),
    setBadge: async (badge: Badge) => {
      await api.action.setBadgeBackgroundColor({ color: badge.color });
      await api.action.setBadgeText({ text: badge.text });
    },
  };
}

export function createPopupDeps(api: ChromeApi, env: Environment, helper: HelperClient): PopupDeps {
  const service = createServiceDeps(api, env);
  return {
    currentVersion: service.currentVersion,
    loadCached: () => service.store.load(),
    checkNow: () => runUpdateCheck(service),
    helper,
    download: async (url) => {
      await api.downloads.download({ url });
    },
    openTab: async (url) => {
      await api.tabs.create({ url });
    },
    reload: () => {
      api.runtime.reload();
    },
  };
}
