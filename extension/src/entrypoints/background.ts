import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { listenForDownloads } from "@/download/background";
import { CONTENT_PORT_NAME, TOGGLE_ENABLED_COMMAND } from "@/shared/commands";
import { createChromeLocalStore, createSettingsStore, toggleEnabled } from "@/storage";
import { createServiceDeps, listenForHelperUpdates } from "@/update/chrome";
import { UPDATE_PORT_NAME } from "@/update/relay";
import { ALARM_NAME, ensureDailyAlarm, restoreBadge, runUpdateCheck } from "@/update/service";

export default defineBackground({
  type: "module",
  main() {
    const deps = createServiceDeps(browser, {
      fetch: (input, init) => fetch(input, init),
      now: () => Date.now(),
    });
    const settings = createSettingsStore(createChromeLocalStore());

    const check = (): void => {
      void runUpdateCheck(deps);
    };

    // Listeners are registered synchronously so the worker wakes for them.
    listenForHelperUpdates(browser.runtime);
    listenForDownloads(browser.runtime, browser.downloads);
    browser.runtime.onInstalled.addListener(() => {
      check();
      void ensureDailyAlarm(browser.alarms);
    });
    browser.runtime.onStartup.addListener(() => {
      void restoreBadge(deps).then(check);
      void ensureDailyAlarm(browser.alarms);
    });
    browser.alarms.onAlarm.addListener((alarm) => {
      if (alarm.name === ALARM_NAME) {
        check();
      }
    });
    browser.commands.onCommand.addListener((command) => {
      if (command === TOGGLE_ENABLED_COMMAND) {
        void toggleEnabled(settings);
      }
    });
    // Content scripts hold a port; its close tells them the extension is gone.
    // The popup's helper-update port is handled by listenForHelperUpdates.
    browser.runtime.onConnect.addListener((port) => {
      if (port.name !== CONTENT_PORT_NAME && port.name !== UPDATE_PORT_NAME) {
        port.disconnect();
      }
    });
  },
});
