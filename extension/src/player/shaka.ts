// Browser glue: builds Shaka Player and its UI. Excluded from unit coverage;
// the logic it wires is tested in `shaka-engine.ts`, `session.ts` and others.
import shakaCss from "shaka-player/dist/controls.css?raw";
import shaka from "shaka-player/dist/shaka-player.ui-es2021.js";

import { shakaConfig } from "../parity/policy";
import { adaptShakaCss } from "./css";
import type { EngineFactory } from "./mount-player";
import { createShakaEngine } from "./shaka-engine";
import { UI_CONFIG } from "./ui-config";

let polyfilled = false;

/** Shaka Player with its built-in UI inside our shadow root (ADR 010). */
export const shakaEngineFactory: EngineFactory = {
  css: adaptShakaCss(shakaCss),
  create({ container, video }) {
    if (!polyfilled) {
      shaka.polyfill.installAll();
      polyfilled = true;
    }
    const player = new shaka.Player();
    const attached = player.attach(video);
    const ui = new shaka.ui.Overlay(player, container, video);
    ui.configure(UI_CONFIG);
    const engine = createShakaEngine(player, shakaConfig());
    return {
      ...engine,
      load: async (url, startTime, mimeType) => {
        await attached;
        await engine.load(url, startTime, mimeType);
      },
      // The overlay destroys its player too.
      destroy: () => ui.destroy(),
    };
  },
};
