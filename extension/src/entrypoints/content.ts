import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";

import { startPage } from "@/page";
import { createChromeContentRuntime } from "@/page/chrome-runtime";
import { startContentLifecycle } from "@/page/lifecycle";
import { createParityClient, readAccessToken, readClientId } from "@/parity";
import { createRuntimeDownloader } from "@/player/download";
import { createPlayerRenderer } from "@/player/mount-player";
import { windowNetwork } from "@/player/network";
import { shakaEngineFactory } from "@/player/shaka";
import {
  createChromeLocalStore,
  createPositionStore,
  createSettingsStore,
  systemClock,
} from "@/storage";
import { isBoostyUrl } from "@/shared/match";

export default defineContentScript({
  matches: ["https://boosty.to/*"],
  runAt: "document_idle",
  main(ctx) {
    if (!isBoostyUrl(window.location.href)) {
      return;
    }
    const store = createChromeLocalStore();
    const settingsStore = createSettingsStore(store);
    const positions = createPositionStore({ store });
    const fetch = window.fetch.bind(window);
    const lifecycle = startContentLifecycle({
      runtime: createChromeContentRuntime(browser),
      start: (settings) =>
        startPage({
          document,
          window,
          fetch,
          useOriginalPlayer: () => settings().useOriginalPlayer,
          renderPlayer: createPlayerRenderer({
            engine: shakaEngineFactory,
            version: browser.runtime.getManifest().version,
            settings,
            saveSettings: (patch) => {
              // A lost extension context throws; playback goes on.
              try {
                void settingsStore.save(patch).catch(() => undefined);
              } catch {
                // Nothing to save to.
              }
            },
            positions,
            network: windowNetwork(window),
            download: createRuntimeDownloader(() => browser.runtime),
            parity: (video) =>
              createParityClient(
                video,
                {
                  clientId: readClientId(window.localStorage),
                  userId: null,
                  locale: null,
                  accessToken: () => readAccessToken(document.cookie),
                },
                {
                  fetch,
                  beacon: (url, body) => navigator.sendBeacon(url, body),
                  clock: systemClock,
                },
              ),
          }),
        }),
    });
    // WXT also invalidates an old copy when a newer one starts on the page.
    ctx.onInvalidated(lifecycle.teardown);
  },
});
