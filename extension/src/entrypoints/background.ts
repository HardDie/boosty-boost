import { browser } from "wxt/browser";
import { defineBackground } from "wxt/utils/define-background";

import { createServiceDeps } from "@/update/chrome";
import { ALARM_NAME, ensureDailyAlarm, restoreBadge, runUpdateCheck } from "@/update/service";

export default defineBackground({
  type: "module",
  main() {
    const deps = createServiceDeps(browser, {
      fetch: (input, init) => fetch(input, init),
      now: () => Date.now(),
    });

    const check = (): void => {
      void runUpdateCheck(deps);
    };

    // Listeners are registered synchronously so the worker wakes for them.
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
  },
});
