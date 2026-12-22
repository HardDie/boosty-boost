import { browser } from "wxt/browser";

import { mountEnabledToggle } from "@/popup/enabled-toggle";
import { TOGGLE_ENABLED_COMMAND } from "@/shared/commands";
import { createChromeLocalStore, createSettingsStore } from "@/storage";
import { createPopupDeps } from "@/update/chrome";
import { unavailableHelper } from "@/update/helper";
import { mountPopup } from "@/update/popup";

const toggle = document.getElementById("toggle");
if (toggle !== null) {
  const settings = createSettingsStore(createChromeLocalStore());
  void mountEnabledToggle(toggle, {
    load: async () => (await settings.load()).enabled,
    save: async (enabled) => {
      await settings.save({ enabled });
    },
    shortcut: async () =>
      (await browser.commands.getAll()).find((c) => c.name === TOGGLE_ENABLED_COMMAND)?.shortcut,
  });
}

const root = document.getElementById("app");
if (root !== null) {
  const deps = createPopupDeps(
    browser,
    { fetch: (input, init) => fetch(input, init), now: () => Date.now() },
    unavailableHelper,
  );
  void mountPopup(root, deps);
}
