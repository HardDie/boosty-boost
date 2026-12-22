import { bindTheme, themeCss } from "../shared/theme";
import type { Unsubscribe } from "./types";

/** Marks our host of the "Use Boosty Boost player" button. */
export const RETURN_ATTRIBUTE = "data-boosty-boost-return";

/** Text of the button. */
export const RETURN_TEXT = "Use Boosty Boost player";

const HOST_STYLE = "display:block;text-align:right;";

const STYLE = `
${themeCss(":host")}
button {
  margin: 6px 0; padding: 4px 10px; font: 500 12px/1.4 var(--bb-font); color: var(--bb-muted);
  background: transparent; border: 1px solid var(--bb-border); border-radius: var(--bb-radius-md);
  cursor: pointer; transition: color var(--bb-duration), background-color var(--bb-duration);
}
button:hover { color: var(--bb-text); background: var(--bb-surface-hover); }
button:focus-visible { outline: none; color: var(--bb-text); box-shadow: var(--bb-focus); }
`;

/**
 * Adds a small button right after a restored original player (UC-08 1a).
 * It lives in our own Shadow DOM host, outside Boosty's markup.
 * Returns a function that removes it.
 */
export function mountReturnButton(original: HTMLElement, onClick: () => void): Unsubscribe {
  const doc = original.ownerDocument;
  const host = doc.createElement("div");
  host.setAttribute(RETURN_ATTRIBUTE, "");
  host.setAttribute("style", HOST_STYLE);
  const shadow = host.attachShadow({ mode: "open" });
  const style = doc.createElement("style");
  style.textContent = STYLE;
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = RETURN_TEXT;
  button.addEventListener("click", () => {
    onClick();
  });
  shadow.append(style, button);
  original.after(host);
  const unbindTheme = bindTheme(host);
  return () => {
    unbindTheme();
    host.remove();
  };
}
