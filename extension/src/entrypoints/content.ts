import { defineContentScript } from "wxt/utils/define-content-script";

import { startPage } from "@/page";
import { isBoostyUrl } from "@/shared/match";

export default defineContentScript({
  matches: ["https://boosty.to/*"],
  runAt: "document_idle",
  main(ctx) {
    if (!isBoostyUrl(window.location.href)) {
      return;
    }
    const page = startPage({
      document,
      window,
      fetch: window.fetch.bind(window),
      // The settings module (roadmap step 11) provides the real flag.
      useOriginalPlayer: () => false,
    });
    ctx.onInvalidated(page.stop);
  },
});
