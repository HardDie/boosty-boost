import type { Unsubscribe } from "./types";

/** Marks our host of the "Use Boosty Boost player" button. */
export const RETURN_ATTRIBUTE = "data-boosty-boost-return";

/** Text of the button. */
export const RETURN_TEXT = "Use Boosty Boost player";

const HOST_STYLE = "display:block;text-align:right;";

const STYLE = `
button {
  margin: 6px 0;
  padding: 3px 10px;
  font: 13px/1.4 system-ui, sans-serif;
  color: inherit;
  background: transparent;
  border: 1px solid rgba(128, 128, 128, 0.5);
  border-radius: 4px;
  cursor: pointer;
  opacity: 0.75;
}
button:hover, button:focus-visible { opacity: 1; }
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
  return () => {
    host.remove();
  };
}
