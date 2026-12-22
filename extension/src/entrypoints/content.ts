import { defineContentScript } from "wxt/utils/define-content-script";

import { isBoostyUrl } from "@/shared/match";

export default defineContentScript({
  matches: ["https://boosty.to/*"],
  runAt: "document_idle",
  main() {
    if (!isBoostyUrl(window.location.href)) {
      return;
    }
    // Player replacement arrives in later roadmap steps.
  },
});
