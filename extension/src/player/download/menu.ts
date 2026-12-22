// Download button and quality menu in `slots.actions` (roadmap step 12, UC-09).
import type { BoostyResult, Mp4Quality, VideoSource } from "../../boosty/types";
import type { Notify, Unsubscribe } from "../types";
import type { DownloadRequester } from "./client";
import { startDownload } from "./flow";
import { downloadChoices } from "./qualities";

/** Styles of the button; scoped by the player's shadow root. */
export const DOWNLOAD_CSS = `
.bb-download { position: relative; display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.bb-download button { font: 500 13px/1.4 var(--bb-font); cursor: pointer; border: 0; color: var(--bb-text); }
.bb-download .bb-download-toggle {
  width: 32px; height: 32px; padding: 0; border-radius: 50%; background: rgba(0, 0, 0, 0.45);
  font-size: 15px; opacity: 0.85;
  transition: background-color var(--bb-duration), opacity var(--bb-duration);
}
.bb-download-toggle:hover, .bb-download-toggle[aria-expanded="true"] { background: rgba(0, 0, 0, 0.7); opacity: 1; }
.bb-download-toggle:focus-visible { outline: none; opacity: 1; box-shadow: var(--bb-focus); }
.bb-download-menu {
  display: flex; flex-direction: column; min-width: 96px; padding: var(--bb-space-1);
  background: var(--bb-surface); border: 1px solid var(--bb-border);
  border-radius: var(--bb-radius-md); box-shadow: var(--bb-shadow);
}
.bb-download-menu[hidden] { display: none; }
.bb-download-menu button {
  background: transparent; padding: 6px 14px; text-align: right; border-radius: var(--bb-radius-sm);
  font-variant-numeric: tabular-nums;
}
.bb-download-menu button:hover, .bb-download-menu button:focus-visible {
  background: var(--bb-surface-hover); color: var(--bb-accent-text); outline: none;
}
.bb-download-menu button:disabled { opacity: 0.5; cursor: default; }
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
  /** Shows a toast of the error UI (roadmap step 9). */
  readonly notify: Notify;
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
  box.append(toggle, menu);
  options.slot.append(style, box);

  let busy = false;

  const items = (): HTMLButtonElement[] => [...menu.querySelectorAll("button")];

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
    options.notify("Getting a fresh link…", "info");
    const outcome = await startDownload(quality, options);
    busy = false;
    close();
    if (outcome.ok) {
      options.notify(`Download started: ${outcome.filename}`, "info");
    } else {
      options.notify(outcome.error, "error");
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
    toggle.removeEventListener("click", onToggle);
    box.removeEventListener("keydown", onKeyDown);
    view?.removeEventListener("pointerdown", onOutside, true);
    style.remove();
    box.remove();
  };
}
