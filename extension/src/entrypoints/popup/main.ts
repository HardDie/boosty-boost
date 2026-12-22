import { browser } from "wxt/browser";

import { mountEnabledToggle } from "@/popup/enabled-toggle";
import { TOGGLE_ENABLED_COMMAND } from "@/shared/commands";
import { themeCss } from "@/shared/theme";
import { createChromeLocalStore, createSettingsStore } from "@/storage";
import { createPopupDeps, createPopupHelper } from "@/update/chrome";
import { mountPopup } from "@/update/popup";

// Design tokens (ADR 011); `style.css` uses them.
const tokens = document.createElement("style");
tokens.textContent = themeCss(":root");
document.head.prepend(tokens);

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
    createPopupHelper(browser.runtime),
  );
  void mountPopup(root, deps);
}
