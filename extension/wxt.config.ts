import { defineConfig } from "wxt";

import { TOGGLE_ENABLED_COMMAND, TOGGLE_ENABLED_KEY } from "./src/shared/commands";

// Public half of the signing key. It pins the extension ID:
// fndjhinjijfmabehhdgnpdclnhblphhm. Never change it (ADR 003).
const MANIFEST_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAtWJtr0uhR8S8P6izLPpTRsMU4ZzkExMI+M8uZzgX2sxb/WQoWMd+pzTw/vAmAuzFdywx3sFm+7wlHzFEntMTGbBCU+xNU+8lzPGwoNOmTz3MISxR7uTGbxVQDUaxJidQgoLIh1UKFQyejlsKBG0OwDNHSDgL7YuO2QYNc5giLaslovjdwPQEjp4xoGIwsjNNPooWYNU61+nCO3/bvZsmB1KAnrfELhdnFb4304oL9Aj5iIBeEEDctM6l6Q7srl3aQjAGpcy3G7/KAlTj/p3+L8KO6jCbAp35md7gkAYZsecVuyDwVPFsCDHvI5uC9LDjONvoOZ4c3l47VnyxLFxvdwIDAQAB";

const ICONS = {
  16: "icon/16.png",
  32: "icon/32.png",
  48: "icon/48.png",
  128: "icon/128.png",
};

export default defineConfig({
  srcDir: "src",
  // Explicit imports only; no auto-import globals.
  imports: false,
  manifestVersion: 3,
  manifest: {
    name: "Boosty Boost",
    description: "Replaces the boosty.to video player with a stable one.",
    key: MANIFEST_KEY,
    // Our own icon (ADR 011); source `src/assets/icon.svg`; PNGs in `public/icon/` by `scripts/icons.ts`.
    icons: ICONS,
    action: { default_icon: ICONS, default_title: "Boosty Boost" },
    permissions: ["storage", "alarms", "downloads", "nativeMessaging"],
    // On/off shortcut (UC-14); users change it at chrome://extensions/shortcuts.
    commands: {
      [TOGGLE_ENABLED_COMMAND]: {
        suggested_key: { default: TOGGLE_ENABLED_KEY },
        description: "Turn Boosty Boost on or off on boosty.to",
      },
    },
    host_permissions: [
      "https://boosty.to/*",
      "https://api.boosty.to/*",
      "https://*.okcdn.ru/*",
      // Update checks and release assets (ADR 003).
      "https://api.github.com/*",
      "https://github.com/*",
      "https://objects.githubusercontent.com/*",
      "https://release-assets.githubusercontent.com/*",
    ],
  },
});
