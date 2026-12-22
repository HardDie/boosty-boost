import { describe, expect, it, vi } from "vitest";

import {
  adaptPort,
  createPopupDeps,
  createPopupHelper,
  createServiceDeps,
  listenForHelperUpdates,
  nativeConnector,
  type ChromeApi,
  type ChromePort,
  type MessagingRuntime,
} from "./chrome";
import { unavailableHelper } from "./helper";
import { HOST_NAME, HOST_NOT_FOUND } from "./native";
import { UPDATE_PORT_NAME } from "./relay";
import { STORAGE_KEY } from "./store";
import { fetchReturning, jsonResponse, memoryArea, releaseJson } from "./testing";

function fakeApi() {
  const area = memoryArea();
  const api = {
    runtime: { getManifest: () => ({ version: "1.0.0" }) },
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
  });
});

class FakeChromePort implements ChromePort {
  readonly posted: unknown[] = [];
  disconnected = false;
  private readonly messages: ((message: unknown) => void)[] = [];
  private readonly drops: (() => void)[] = [];

  constructor(readonly name: string) {}

  readonly onMessage = {
    addListener: (listener: (message: unknown) => void) => {
      this.messages.push(listener);
    },
  };

  readonly onDisconnect = {
    addListener: (listener: () => void) => {
      this.drops.push(listener);
    },
  };

  postMessage(message: unknown): void {
    this.posted.push(message);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  reply(message: unknown): void {
    for (const listener of this.messages) {
      listener(message);
    }
  }

  drop(): void {
    for (const listener of this.drops) {
      listener();
    }
  }
}

function fakeRuntime() {
  const ports: FakeChromePort[] = [];
  const connectListeners: ((port: ChromePort) => void)[] = [];
  const runtime = {
    lastError: undefined as { message?: string } | undefined,
    connectNative: vi.fn((name: string) => {
      const port = new FakeChromePort(name);
      ports.push(port);
      return port;
    }),
    connect: vi.fn((info: { name: string }) => {
      const port = new FakeChromePort(info.name);
      ports.push(port);
      return port;
    }),
    reload: vi.fn(),
    onConnect: {
      addListener: (listener: (port: ChromePort) => void) => {
        connectListeners.push(listener);
      },
    },
  } satisfies MessagingRuntime;
  const last = (): FakeChromePort => {
    const port = ports.at(-1);
    if (port === undefined) {
      throw new Error("no port");
    }
    return port;
  };
  const incoming = (port: ChromePort): void => {
    for (const listener of connectListeners) {
      listener(port);
    }
  };
  return { runtime, last, incoming };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("adaptPort", () => {
  it("forwards calls and reads lastError on disconnect", () => {
    const { runtime } = fakeRuntime();
    const raw = new FakeChromePort("x");
    const port = adaptPort(raw, runtime);
    const messages: unknown[] = [];
    const errors: (string | undefined)[] = [];
    port.onMessage((m) => messages.push(m));
    port.onDisconnect((e) => errors.push(e));
    port.postMessage({ a: 1 });
    raw.reply("hi");
    runtime.lastError = { message: HOST_NOT_FOUND };
    raw.drop();
    runtime.lastError = undefined;
    raw.drop();
    port.disconnect();
    expect(raw.posted).toEqual([{ a: 1 }]);
    expect(messages).toEqual(["hi"]);
    expect(errors).toEqual([HOST_NOT_FOUND, undefined]);
    expect(raw.disconnected).toBe(true);
  });

  it("connects natively by host name", () => {
    const { runtime } = fakeRuntime();
    nativeConnector(runtime)(HOST_NAME);
    expect(runtime.connectNative).toHaveBeenCalledWith(HOST_NAME);
  });
});

describe("createPopupHelper", () => {
  it("pings natively and updates through the background port", async () => {
    const { runtime, last } = fakeRuntime();
    const helper = createPopupHelper(runtime);
    const status = helper.status();
    expect(runtime.connectNative).toHaveBeenCalledWith(HOST_NAME);
    runtime.lastError = { message: HOST_NOT_FOUND };
    last().drop();
    await expect(status).resolves.toEqual({ kind: "not-installed" });
    runtime.lastError = undefined;

    const result = helper.requestUpdate("1.1.0", () => undefined);
    expect(runtime.connect).toHaveBeenCalledWith({ name: UPDATE_PORT_NAME });
    expect(last().posted).toEqual([{ type: "update", version: "1.1.0" }]);
    last().reply({ type: "result", result: { ok: true, version: "1.1.0" } });
    await expect(result).resolves.toEqual({ ok: true, version: "1.1.0" });
  });
});

describe("listenForHelperUpdates", () => {
  it("serves update ports and reloads after done", async () => {
    const { runtime, last, incoming } = fakeRuntime();
    listenForHelperUpdates(runtime);

    incoming(new FakeChromePort("other"));
    expect(runtime.connectNative).not.toHaveBeenCalled();

    const popup = new FakeChromePort(UPDATE_PORT_NAME);
    incoming(popup);
    popup.reply({ type: "update", version: "1.1.0" });
    expect(runtime.connectNative).toHaveBeenCalledWith(HOST_NAME);
    const native = last();
    expect(native.posted).toEqual([{ protocol: 1, id: "1", type: "update", version: "1.1.0" }]);
    native.reply({ protocol: 1, id: "1", type: "done", version: "1.1.0" });
    await flush();
    expect(popup.posted).toEqual([{ type: "result", result: { ok: true, version: "1.1.0" } }]);
    expect(runtime.reload).toHaveBeenCalledOnce();
  });
});
