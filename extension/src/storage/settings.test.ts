import { describe, expect, it } from "vitest";

import { createMemoryStore, type KeyValueStore } from "./kv-store";
import {
  applySettingsPatch,
  createSettingsStore,
  DEFAULT_SETTINGS,
  parseSettings,
  SETTINGS_KEY,
  SETTINGS_SCHEMA_VERSION,
  type Settings,
  settingsFromChange,
  toggleEnabled,
} from "./settings";

const custom: Settings = {
  playbackRate: 1.5,
  quality: 1080,
  volume: 0.4,
  muted: true,
  showStats: false,
  useOriginalPlayer: true,
  enabled: false,
};

describe("DEFAULT_SETTINGS", () => {
  it("has the agreed defaults and is frozen", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      playbackRate: 1,
      quality: "auto",
      volume: 1,
      muted: false,
      showStats: true,
      useOriginalPlayer: false,
      enabled: true,
    });
    expect(Object.isFrozen(DEFAULT_SETTINGS)).toBe(true);
  });
});

describe("parseSettings", () => {
  it.each([undefined, null, 42, "x", [], [1]])("gives defaults for %j", (raw) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });

  it("returns a fresh object, not the frozen defaults", () => {
    const parsed = parseSettings(undefined);
    expect(parsed).not.toBe(DEFAULT_SETTINGS);
    parsed.volume = 0.5;
    expect(DEFAULT_SETTINGS.volume).toBe(1);
  });

  it("keeps every valid field", () => {
    expect(parseSettings({ schemaVersion: 1, ...custom })).toEqual(custom);
  });

  it("fills missing fields with defaults", () => {
    expect(parseSettings({ volume: 0.2 })).toEqual({ ...DEFAULT_SETTINGS, volume: 0.2 });
  });

  it("ignores unknown fields and future schema versions", () => {
    expect(parseSettings({ schemaVersion: 99, muted: true, extra: 1 })).toEqual({
      ...DEFAULT_SETTINGS,
      muted: true,
    });
  });

  it.each<[keyof Settings, unknown]>([
    ["playbackRate", 0.1],
    ["playbackRate", 4.5],
    ["playbackRate", Number.NaN],
    ["playbackRate", Number.POSITIVE_INFINITY],
    ["playbackRate", "1.5"],
    ["quality", "1080"],
    ["quality", 0],
    ["quality", -720],
    ["quality", 720.5],
    ["quality", null],
    ["volume", -0.1],
    ["volume", 1.1],
    ["volume", "1"],
    ["muted", 1],
    ["showStats", "true"],
    ["useOriginalPlayer", null],
    ["enabled", "yes"],
  ])("falls back on %s = %j, alone", (key, value) => {
    const parsed = parseSettings({ ...custom, [key]: value });
    expect(parsed).toEqual({ ...custom, [key]: DEFAULT_SETTINGS[key] });
  });

  it.each([0.25, 4])("accepts the playback rate bound %d", (rate) => {
    expect(parseSettings({ playbackRate: rate }).playbackRate).toBe(rate);
  });

  it.each([0, 1])("accepts the volume bound %d", (volume) => {
    expect(parseSettings({ volume }).volume).toBe(volume);
  });
});

describe("applySettingsPatch", () => {
  it("applies valid fields and keeps the base for invalid ones", () => {
    const next = applySettingsPatch(custom, { volume: 0.9, playbackRate: 10, quality: "auto" });
    expect(next).toEqual({ ...custom, volume: 0.9, quality: "auto" });
  });

  it("does not change the base object", () => {
    const base = { ...custom };
    applySettingsPatch(base, { muted: false });
    expect(base).toEqual(custom);
  });
});

describe("createSettingsStore", () => {
  it("loads defaults from an empty store", async () => {
    const settings = createSettingsStore(createMemoryStore());
    expect(await settings.load()).toEqual(DEFAULT_SETTINGS);
  });

  it("saves a patch with the schema version and reads it back", async () => {
    const kv = createMemoryStore();
    const settings = createSettingsStore(kv);
    expect(await settings.save({ playbackRate: 2 })).toEqual({
      ...DEFAULT_SETTINGS,
      playbackRate: 2,
    });
    expect(await settings.save({ quality: 720 })).toEqual({
      ...DEFAULT_SETTINGS,
      playbackRate: 2,
      quality: 720,
    });
    expect(kv.snapshot()[SETTINGS_KEY]).toEqual({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      ...DEFAULT_SETTINGS,
      playbackRate: 2,
      quality: 720,
    });
    expect(await createSettingsStore(kv).load()).toMatchObject({ playbackRate: 2, quality: 720 });
  });

  it("repairs a corrupt stored object on the next save", async () => {
    const kv = createMemoryStore({ [SETTINGS_KEY]: { volume: "loud", muted: true } });
    const settings = createSettingsStore(kv);
    expect(await settings.load()).toEqual({ ...DEFAULT_SETTINGS, muted: true });
    await settings.save({});
    expect(kv.snapshot()[SETTINGS_KEY]).toEqual({
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      ...DEFAULT_SETTINGS,
      muted: true,
    });
  });

  it("resets to defaults", async () => {
    const kv = createMemoryStore();
    const settings = createSettingsStore(kv);
    await settings.save({ muted: true });
    await settings.reset();
    expect(kv.snapshot()).toEqual({});
    expect(await settings.load()).toEqual(DEFAULT_SETTINGS);
  });

  it("loads defaults when storage fails, and save reports the failure", async () => {
    const broken: KeyValueStore = {
      get: () => Promise.reject(new Error("read")),
      set: () => Promise.reject(new Error("write")),
      remove: () => Promise.reject(new Error("remove")),
    };
    const settings = createSettingsStore(broken);
    expect(await settings.load()).toEqual(DEFAULT_SETTINGS);
    await expect(settings.save({ muted: true })).rejects.toThrow("write");
    await expect(settings.reset()).rejects.toThrow("remove");
  });
});

describe("enabled", () => {
  it("defaults to true for settings stored before the field existed", () => {
    expect(parseSettings({ schemaVersion: 1, muted: true }).enabled).toBe(true);
  });
});

describe("settingsFromChange", () => {
  it("ignores events without the settings key", () => {
    expect(settingsFromChange({ other: { newValue: 1 } })).toBeUndefined();
  });

  it("parses the new value", () => {
    expect(settingsFromChange({ [SETTINGS_KEY]: { newValue: { enabled: false } } })).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
    });
  });

  it("gives the defaults when the key was removed", () => {
    expect(settingsFromChange({ [SETTINGS_KEY]: {} })).toEqual(DEFAULT_SETTINGS);
  });
});

describe("toggleEnabled", () => {
  it("flips the stored flag and keeps other fields", async () => {
    const kv = createMemoryStore({ [SETTINGS_KEY]: { muted: true } });
    const settings = createSettingsStore(kv);
    expect(await toggleEnabled(settings)).toMatchObject({ enabled: false, muted: true });
    expect(await toggleEnabled(settings)).toMatchObject({ enabled: true, muted: true });
  });
});
