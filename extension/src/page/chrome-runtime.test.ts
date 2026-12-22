import { describe, expect, it, vi } from "vitest";

import { CONTENT_PORT_NAME } from "../shared/commands";
import { DEFAULT_SETTINGS, SETTINGS_KEY, type StorageChangeLike } from "../storage/settings";
import { type ChromeContentApi, createChromeContentRuntime, type PortLike } from "./chrome-runtime";

type Changes = Readonly<Record<string, StorageChangeLike | undefined>>;
type ChangeListener = (changes: Changes, areaName: string) => void;

function fakeApi(stored: Record<string, unknown> = {}) {
  const changeListeners = new Set<ChangeListener>();
  const disconnectListeners = new Set<() => void>();
  const disconnect = vi.fn();
  const port: PortLike = {
    onDisconnect: {
      addListener: (cb) => disconnectListeners.add(cb),
      removeListener: (cb) => disconnectListeners.delete(cb),
    },
    disconnect,
  };
  const runtime = {
    id: "fndjhinjijfmabehhdgnpdclnhblphhm" as string | undefined,
    lastError: undefined as unknown,
    connect: vi.fn<(info: { name: string }) => PortLike>(() => port),
  };
  const api = {
    runtime,
    storage: {
      local: {
        get: vi.fn((key: string) => Promise.resolve({ [key]: stored[key] })),
        set: vi.fn(() => Promise.resolve()),
        remove: vi.fn(() => Promise.resolve()),
      },
      onChanged: {
        addListener: (cb: ChangeListener) => changeListeners.add(cb),
        removeListener: (cb: ChangeListener) => changeListeners.delete(cb),
      },
    },
  } satisfies ChromeContentApi;
  return {
    api,
    port,
    disconnect,
    changeListeners,
    disconnectListeners,
    emit: (changes: Changes, area = "local") => {
      for (const cb of changeListeners) {
        cb(changes, area);
      }
    },
    closePort: () => {
      for (const cb of disconnectListeners) {
        cb();
      }
    },
  };
}

const invalidated = () => {
  throw new Error("Extension context invalidated.");
};

describe("isContextValid", () => {
  it("is true while runtime.id is set", () => {
    const { api } = fakeApi();
    const runtime = createChromeContentRuntime(api);
    expect(runtime.isContextValid()).toBe(true);
    api.runtime.id = undefined;
    expect(runtime.isContextValid()).toBe(false);
  });

  it("is false without chrome.runtime or when reading it throws", () => {
    expect(createChromeContentRuntime({}).isContextValid()).toBe(false);
    const api = {} as ChromeContentApi;
    Object.defineProperty(api, "runtime", { get: invalidated });
    expect(createChromeContentRuntime(api).isContextValid()).toBe(false);
  });
});

describe("loadSettings", () => {
  it("reads the stored settings", async () => {
    const { api } = fakeApi({ [SETTINGS_KEY]: { enabled: false } });
    expect(await createChromeContentRuntime(api).loadSettings()).toEqual({
      ...DEFAULT_SETTINGS,
      enabled: false,
    });
  });

  it("gives the defaults when storage is gone or throws", async () => {
    expect(await createChromeContentRuntime({}).loadSettings()).toEqual(DEFAULT_SETTINGS);
    const { api } = fakeApi();
    api.storage.local.get.mockImplementation(invalidated);
    expect(await createChromeContentRuntime(api).loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe("onSettingsChange", () => {
  it("reports local settings changes only", () => {
    const fake = fakeApi();
    const listener = vi.fn();
    const off = createChromeContentRuntime(fake.api).onSettingsChange(listener);
    fake.emit({ other: { newValue: 1 } });
    fake.emit({ [SETTINGS_KEY]: { newValue: { enabled: false } } }, "sync");
    expect(listener).not.toHaveBeenCalled();
    fake.emit({ [SETTINGS_KEY]: { newValue: { enabled: false } } });
    expect(listener).toHaveBeenCalledWith({ ...DEFAULT_SETTINGS, enabled: false });
    off();
    expect(fake.changeListeners.size).toBe(0);
  });

  it("never throws in a dead context", () => {
    expect(() => {
      createChromeContentRuntime({}).onSettingsChange(vi.fn())();
    }).not.toThrow();
    const fake = fakeApi();
    const runtime = createChromeContentRuntime(fake.api);
    const off = runtime.onSettingsChange(vi.fn());
    fake.api.storage.onChanged.removeListener = invalidated;
    expect(off).not.toThrow();
    fake.api.storage.onChanged.addListener = invalidated;
    expect(() => {
      runtime.onSettingsChange(vi.fn())();
    }).not.toThrow();
  });
});

describe("connect", () => {
  it("opens a named port and reports its close once", () => {
    const fake = fakeApi();
    const onDisconnect = vi.fn();
    createChromeContentRuntime(fake.api).connect(onDisconnect);
    expect(fake.api.runtime.connect).toHaveBeenCalledWith({ name: CONTENT_PORT_NAME });
    fake.api.runtime.lastError = { message: "gone" };
    fake.closePort();
    fake.closePort();
    expect(onDisconnect).toHaveBeenCalledOnce();
  });

  it("closes the port without reporting it", () => {
    const fake = fakeApi();
    const onDisconnect = vi.fn();
    const close = createChromeContentRuntime(fake.api).connect(onDisconnect);
    close();
    expect(fake.disconnect).toHaveBeenCalledOnce();
    expect(fake.disconnectListeners.size).toBe(0);
    expect(onDisconnect).not.toHaveBeenCalled();
  });

  it("reports a close at once when connecting fails", () => {
    const fake = fakeApi();
    fake.api.runtime.connect.mockImplementation(invalidated);
    const onDisconnect = vi.fn();
    const close = createChromeContentRuntime(fake.api).connect(onDisconnect);
    expect(onDisconnect).toHaveBeenCalledOnce();
    expect(close).not.toThrow();
    const missing = vi.fn();
    createChromeContentRuntime({}).connect(missing);
    expect(missing).toHaveBeenCalledOnce();
  });

  it("never throws when the port is dead", () => {
    const fake = fakeApi();
    fake.port.onDisconnect.addListener = invalidated;
    fake.port.disconnect = invalidated;
    const close = createChromeContentRuntime(fake.api).connect(vi.fn());
    expect(close).not.toThrow();
  });
});
