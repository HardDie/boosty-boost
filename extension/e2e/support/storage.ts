import type { Worker } from "@playwright/test";

import { SETTINGS_KEY, type Settings } from "../../src/storage/settings";

/** Reads one `chrome.storage.local` key through the service worker. */
export async function readStorage(worker: Worker, key: string): Promise<unknown> {
  return worker.evaluate(async (name) => (await chrome.storage.local.get(name))[name], key);
}

/** The saved settings (ADR 006); missing fields are undefined. */
export async function readSettings(worker: Worker): Promise<Partial<Settings>> {
  return (await readStorage(worker, SETTINGS_KEY)) ?? {};
}
