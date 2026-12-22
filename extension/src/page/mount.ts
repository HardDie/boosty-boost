import { bindTheme } from "../shared/theme";
import { HOST_ATTRIBUTE } from "./selectors";
import { suppressVideos } from "./suppress";

/** Marks an original player we hid. */
export const HIDDEN_ATTRIBUTE = "data-boosty-boost-hidden";

/** Our player slot next to a hidden Boosty player. */
export interface Mount {
  /** Host element placed right after the original player. */
  readonly host: HTMLElement;
  /** Open shadow root of `host`; site CSS does not reach it. */
  readonly shadow: ShadowRoot;
  /** True after `restore()`. */
  isRestored(): boolean;
  /** Removes our host and shows the original player again (UC-08). */
  restore(): void;
}

/** Options of {@link mountReplacement}. */
export interface MountOptions {
  /** Injected for tests; defaults to the global one. */
  readonly MutationObserver?: typeof MutationObserver;
}

const HOST_STYLE = "display:block;width:100%;";

/**
 * Stops and hides `original`, then adds a Shadow DOM host after it.
 * Nothing of the original is removed, so `restore()` brings it back.
 */
export function mountReplacement(original: HTMLElement, options: MountOptions = {}): Mount {
  const release = suppressVideos(original, options.MutationObserver);

  const display = original.style.getPropertyValue("display");
  const priority = original.style.getPropertyPriority("display");
  original.style.setProperty("display", "none", "important");
  original.setAttribute(HIDDEN_ATTRIBUTE, "");

  const host = original.ownerDocument.createElement("div");
  host.setAttribute(HOST_ATTRIBUTE, "");
  host.setAttribute("style", HOST_STYLE);
  const shadow = host.attachShadow({ mode: "open" });
  // Follows Boosty's light or dark theme (ADR 011).
  const unbindTheme = bindTheme(host, options.MutationObserver);
  original.after(host);

  let restored = false;
  return {
    host,
    shadow,
    isRestored: () => restored,
    restore: () => {
      if (restored) {
        return;
      }
      restored = true;
      unbindTheme();
      host.remove();
      if (display === "") {
        original.style.removeProperty("display");
      } else {
        original.style.setProperty("display", display, priority);
      }
      if (original.getAttribute("style") === "") {
        original.removeAttribute("style");
      }
      original.removeAttribute(HIDDEN_ATTRIBUTE);
      release();
    },
  };
}
