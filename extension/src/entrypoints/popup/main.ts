import { browser } from "wxt/browser";

import { createPopupDeps } from "@/update/chrome";
import { unavailableHelper } from "@/update/helper";
import { mountPopup } from "@/update/popup";

const root = document.getElementById("app");
if (root !== null) {
  const deps = createPopupDeps(
    browser,
    { fetch: (input, init) => fetch(input, init), now: () => Date.now() },
    unavailableHelper,
  );
  void mountPopup(root, deps);
}
