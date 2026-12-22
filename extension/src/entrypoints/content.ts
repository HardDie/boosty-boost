import { browser } from "wxt/browser";
import { defineContentScript } from "wxt/utils/define-content-script";

import { startPage } from "@/page";
import { createChromeContentRuntime } from "@/page/chrome-runtime";
import { startContentLifecycle } from "@/page/lifecycle";
import { isBoostyUrl } from "@/shared/match";

export default defineContentScript({
  matches: ["https://boosty.to/*"],
  runAt: "document_idle",
  main(ctx) {
    if (!isBoostyUrl(window.location.href)) {
      return;
    }
    const lifecycle = startContentLifecycle({
      runtime: createChromeContentRuntime(browser),
      start: (settings) =>
        startPage({
          document,
          window,
          fetch: window.fetch.bind(window),
          useOriginalPlayer: () => settings().useOriginalPlayer,
        }),
    });
    // WXT also invalidates an old copy when a newer one starts on the page.
    ctx.onInvalidated(lifecycle.teardown);
  },
});
