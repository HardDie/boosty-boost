// Download button and quality menu in `slots.actions` (roadmap step 12, UC-09).
import type { BoostyResult, Mp4Quality, VideoSource } from "../../boosty/types";
import type { Unsubscribe } from "../types";
import type { DownloadRequester } from "./client";
import { startDownload } from "./flow";
import { downloadChoices } from "./qualities";

/** How long "Download started" stays, milliseconds. */
export const SUCCESS_MESSAGE_MS = 4000;

/** Styles of the button; scoped by the player's shadow root. */
export const DOWNLOAD_CSS = `
.bb-download { position: relative; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.bb-download button { font: inherit; cursor: pointer; border: 0; border-radius: 4px; color: #fff; }
.bb-download-toggle { background: #000a; padding: 4px 10px; font-size: 16px; }
.bb-download-toggle:hover, .bb-download-toggle:focus-visible { background: #000d; }
.bb-download-menu { display: flex; flex-direction: column; background: #000d; border-radius: 4px; padding: 4px; }
.bb-download-menu[hidden] { display: none; }
.bb-download-menu button { background: transparent; padding: 4px 16px; text-align: right; }
.bb-download-menu button:hover, .bb-download-menu button:focus-visible { background: #fff3; }
.bb-download-menu button:disabled { opacity: 0.5; cursor: default; }
.bb-download-message { margin: 0; max-width: 260px; padding: 2px 8px; border-radius: 4px; background: #000d; }
.bb-download-message[hidden] { display: none; }
.bb-download-message[data-error] { color: #ff8a80; }
`;

/** What {@link mountDownloadMenu} needs. */
export interface DownloadMenuOptions {
  /** `PlayerHandle.slots.actions`. */
  readonly slot: HTMLElement;
  /** Current sources (`Session.source`); the menu lists their MP4 files. */
  readonly source: () => VideoSource;
  /** Title for the file name. */
  readonly title: string;
  readonly refresh: () => Promise<BoostyResult<VideoSource>>;
  readonly request: DownloadRequester;
}

function element<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  return node;
}

/**
 * Adds the download button to `slot`; nothing when the video has no MP4 files.
 * The returned function removes it.
 */
export function mountDownloadMenu(options: DownloadMenuOptions): Unsubscribe {
  if (options.source().mp4.length === 0) {
    return () => undefined;
  }
  const doc = options.slot.ownerDocument;
  const view = doc.defaultView;
  const style = doc.createElement("style");
  style.textContent = DOWNLOAD_CSS;
  const box = element(doc, "div", "bb-download");
  const toggle = element(doc, "button", "bb-download-toggle");
  toggle.type = "button";
  toggle.textContent = "⬇";
  toggle.title = "Download";
  toggle.setAttribute("aria-label", "Download");
  toggle.setAttribute("aria-haspopup", "menu");
  toggle.setAttribute("aria-expanded", "false");
  const menu = element(doc, "div", "bb-download-menu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Download quality");
  menu.hidden = true;
  const message = element(doc, "p", "bb-download-message");
  message.setAttribute("role", "status");
  message.hidden = true;
  box.append(toggle, menu, message);
  options.slot.append(style, box);

  let busy = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const items = (): HTMLButtonElement[] => [...menu.querySelectorAll("button")];

  const showMessage = (text: string, error: boolean): void => {
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
      hideTimer = undefined;
    }
    message.textContent = text;
    message.hidden = text === "";
    if (error) {
      message.setAttribute("data-error", "");
    } else {
      message.removeAttribute("data-error");
    }
  };

  const close = (): void => {
    menu.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  };

  const choose = async (quality: Mp4Quality): Promise<void> => {
    if (busy) {
      return;
    }
    busy = true;
    for (const item of items()) {
      item.disabled = true;
    }
    showMessage("Getting a fresh link…", false);
    const outcome = await startDownload(quality, options);
    busy = false;
    close();
    if (outcome.ok) {
      showMessage(`Download started: ${outcome.filename}`, false);
      hideTimer = setTimeout(() => {
        showMessage("", false);
      }, SUCCESS_MESSAGE_MS);
    } else {
      showMessage(outcome.error, true);
    }
  };

  const open = (): void => {
    const choices = downloadChoices(options.source());
    menu.replaceChildren(
      ...choices.map(({ source, label }) => {
        const item = element(doc, "button", "bb-download-item");
        item.type = "button";
        item.setAttribute("role", "menuitem");
        item.dataset["quality"] = source.quality;
        item.textContent = label;
        item.addEventListener("click", () => {
          void choose(source.quality);
        });
        return item;
      }),
    );
    menu.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    showMessage("", false);
    items()[0]?.focus({ preventScroll: true });
  };

  const onToggle = (): void => {
    if (busy) {
      return;
    }
    if (menu.hidden) {
      open();
    } else {
      close();
    }
  };

  // Arrows move inside the menu and must not seek; Escape closes it.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (menu.hidden) {
      return;
    }
    const list = items();
    const index = list.findIndex((item) => item === event.target);
    if (event.key === "Escape") {
      close();
      toggle.focus({ preventScroll: true });
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const step = event.key === "ArrowDown" ? 1 : -1;
      const next = list[(index + step + list.length) % list.length];
      next?.focus({ preventScroll: true });
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  // A click anywhere else closes the menu; the shadow root retargets events.
  const onOutside = (event: Event): void => {
    if (!menu.hidden && !event.composedPath().includes(box)) {
      close();
    }
  };

  toggle.addEventListener("click", onToggle);
  box.addEventListener("keydown", onKeyDown);
  view?.addEventListener("pointerdown", onOutside, true);

  return () => {
    if (hideTimer !== undefined) {
      clearTimeout(hideTimer);
    }
    toggle.removeEventListener("click", onToggle);
    box.removeEventListener("keydown", onKeyDown);
    view?.removeEventListener("pointerdown", onOutside, true);
    style.remove();
    box.remove();
  };
}
