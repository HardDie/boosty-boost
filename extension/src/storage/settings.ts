import * as v from "valibot";

import type { KeyValueStore } from "./kv-store";

/** Storage key of the settings object. */
export const SETTINGS_KEY = "settings";

/** Version of the stored settings shape; bump it with a migration. */
export const SETTINGS_SCHEMA_VERSION = 1;

export const MIN_PLAYBACK_RATE = 0.25;
export const MAX_PLAYBACK_RATE = 4;

/** `"auto"` or a rendition height in pixels, for example 1080. */
export type Quality = "auto" | number;

export interface Settings {
  playbackRate: number;
  quality: Quality;
  volume: number;
  muted: boolean;
  showStats: boolean;
  useOriginalPlayer: boolean;
  /** Master switch on boosty.to; false leaves the site untouched. */
  enabled: boolean;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  playbackRate: 1,
  quality: "auto",
  volume: 1,
  muted: false,
  showStats: true,
  useOriginalPlayer: false,
  enabled: true,
});

const finite = v.pipe(v.number(), v.finite());

/** One schema per field, so a bad field falls back alone. */
const fieldSchemas: { [K in keyof Settings]: v.GenericSchema<unknown, Settings[K]> } = {
  playbackRate: v.pipe(finite, v.minValue(MIN_PLAYBACK_RATE), v.maxValue(MAX_PLAYBACK_RATE)),
  quality: v.union([v.literal("auto"), v.pipe(finite, v.integer(), v.minValue(1))]),
  volume: v.pipe(finite, v.minValue(0), v.maxValue(1)),
  muted: v.boolean(),
  showStats: v.boolean(),
  useOriginalPlayer: v.boolean(),
  enabled: v.boolean(),
};

const SETTINGS_FIELDS = Object.keys(fieldSchemas) as (keyof Settings)[];

/** The shape written to storage. */
export type StoredSettings = Settings & { schemaVersion: number };

function pickValid<K extends keyof Settings>(
  key: K,
  value: unknown,
  fallback: Settings[K],
): Settings[K] {
  const schema: v.GenericSchema<unknown, Settings[K]> = fieldSchemas[key];
  const result = v.safeParse(schema, value);
  return result.success ? result.output : fallback;
}

function mergeFields(base: Settings, source: Readonly<Record<string, unknown>>): Settings {
  const out = { ...base };
  for (const key of SETTINGS_FIELDS) {
    if (key in source) {
      // The cast is safe: `pickValid` returns the type of field `key`.
      (out as Record<keyof Settings, unknown>)[key] = pickValid(key, source[key], base[key]);
    }
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Turns any stored value into valid settings.
 * Missing or invalid fields take their defaults, field by field.
 * Version 1 is the only shape so far; later versions add migrations here.
 */
export function parseSettings(raw: unknown): Settings {
  if (!isRecord(raw)) {
    return { ...DEFAULT_SETTINGS };
  }
  return mergeFields({ ...DEFAULT_SETTINGS }, raw);
}

/** Applies the valid fields of `patch`; invalid ones keep the `base` value. */
export function applySettingsPatch(base: Settings, patch: Readonly<Partial<Settings>>): Settings {
  return mergeFields(base, patch);
}

export interface SettingsStore {
  /** Reads settings; a storage error gives the defaults. Never rejects. */
  load(): Promise<Settings>;
  /** Merges valid fields of `patch` into the stored settings and returns the result. */
  save(patch: Readonly<Partial<Settings>>): Promise<Settings>;
  /** Removes stored settings, so the defaults apply. */
  reset(): Promise<void>;
}

export function createSettingsStore(store: KeyValueStore): SettingsStore {
  const load = async (): Promise<Settings> => {
    try {
      return parseSettings(await store.get(SETTINGS_KEY));
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  };
  return {
    load,
    async save(patch) {
      const next = applySettingsPatch(await load(), patch);
      const stored: StoredSettings = { schemaVersion: SETTINGS_SCHEMA_VERSION, ...next };
      await store.set(SETTINGS_KEY, stored);
      return next;
    },
    async reset() {
      await store.remove(SETTINGS_KEY);
    },
  };
}

/** One entry of a `storage.onChanged` event. */
export interface StorageChangeLike {
  readonly newValue?: unknown;
}

/**
 * Reads the new settings from a `storage.onChanged` event.
 * Returns `undefined` when the event did not touch the settings key.
 * A removed key gives the defaults.
 */
export function settingsFromChange(
  changes: Readonly<Record<string, StorageChangeLike | undefined>>,
): Settings | undefined {
  const change = changes[SETTINGS_KEY];
  return change === undefined ? undefined : parseSettings(change.newValue);
}

/** Flips `enabled` and returns the saved settings (keyboard shortcut). */
export async function toggleEnabled(store: SettingsStore): Promise<Settings> {
  const current = await store.load();
  return store.save({ enabled: !current.enabled });
}
