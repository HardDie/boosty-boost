// Thin adapters from the chrome.* APIs to the pure update modules.
import type { Badge } from "./badge";
import type { FetchFn } from "./github";
import type { PopupDeps } from "./popup";
import type { AlarmsApi, UpdateServiceDeps } from "./service";
import { runUpdateCheck } from "./service";
import { createUpdateStore, type KeyValueArea } from "./store";
import type { HelperClient } from "./helper";
import { createNativeHelper, type ConnectNative, type NativePort } from "./native";
import { createRelayedHelper, createUpdateRelay, UPDATE_PORT_NAME } from "./relay";

/** The parts of a `chrome.runtime.Port` the helper code uses. */
export interface ChromePort {
  readonly name: string;
  postMessage(message: unknown): void;
  disconnect(): void;
  readonly onMessage: { addListener(listener: (message: unknown) => void): void };
  readonly onDisconnect: { addListener(listener: () => void): void };
}

/** The parts of `chrome.runtime` used for native messaging and ports. */
export interface MessagingRuntime {
  readonly lastError?: { readonly message?: string } | undefined;
  connectNative(application: string): ChromePort;
  connect(info: { name: string }): ChromePort;
  reload(): void;
  readonly onConnect: { addListener(listener: (port: ChromePort) => void): void };
}

/** The parts of `chrome.*` (WXT `browser`) that updates use. */
export interface ChromeApi {
  readonly runtime: {
    getManifest(): { version: string };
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
  };
}

/**
 * Adapts a port; on disconnect it reads `runtime.lastError`, which Chrome
 * sets only inside that callback (for example "host not found").
 */
export function adaptPort(port: ChromePort, runtime: MessagingRuntime): NativePort {
  return {
    postMessage: (message) => {
      port.postMessage(message);
    },
    onMessage: (listener) => {
      port.onMessage.addListener(listener);
    },
    onDisconnect: (listener) => {
      port.onDisconnect.addListener(() => {
        listener(runtime.lastError?.message);
      });
    },
    disconnect: () => {
      port.disconnect();
    },
  };
}

export function nativeConnector(runtime: MessagingRuntime): ConnectNative {
  return (host) => adaptPort(runtime.connectNative(host), runtime);
}

/** Popup helper: pings the host directly, updates through the background. */
export function createPopupHelper(runtime: MessagingRuntime): HelperClient {
  const native = createNativeHelper({ connect: nativeConnector(runtime) });
  return createRelayedHelper(
    () => native.status(),
    () => adaptPort(runtime.connect({ name: UPDATE_PORT_NAME }), runtime),
  );
}

/** Background: serves helper updates and reloads the extension after one. */
export function listenForHelperUpdates(runtime: MessagingRuntime): void {
  const native = createNativeHelper({ connect: nativeConnector(runtime) });
  const serve = createUpdateRelay(native, () => {
    runtime.reload();
  });
  runtime.onConnect.addListener((port) => {
    if (port.name === UPDATE_PORT_NAME) {
      serve(adaptPort(port, runtime));
    }
  });
}
