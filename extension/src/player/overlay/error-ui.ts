/**
 * Error overlay, toasts and diagnostics panel (roadmap step 9, UC-04).
 * Lives in the overlay slot, inside the fullscreen element.
 */
import type { Clock } from "../../storage/clock";
import { shortcutKey } from "../keyboard";
import { formatTime } from "../recovery/messages";
import type { Session } from "../session";
import type { Notify, PlayerLogEntry, ShowErrorAction, ToastLevel, Unsubscribe } from "../types";
import { OVERLAY_CSS } from "./css";
import { buildReport, formatEntry } from "./report";
import { createRingBuffer } from "./ring-buffer";
import { overlayModel, viewFor } from "./view-model";

/** Log entries kept for the panel and the report. */
export const LOG_LIMIT = 200;
/** How long a toast stays, milliseconds. */
export const TOAST_MS = 6000;
/** Toasts shown at once; the oldest goes first. */
export const MAX_TOASTS = 3;

export const COPY_OK = "Copied to the clipboard.";
export const COPY_DENIED = "The browser blocked the clipboard. Select the text below and copy it.";

/** Options of {@link mountErrorUi}. */
export interface ErrorUiOptions {
  /** The overlay slot of the player. */
  readonly slot: HTMLElement;
  /** Player box; `d` toggles the panel while focus is inside. */
  readonly root: HTMLElement;
  readonly session: Pick<Session, "on" | "retry" | "state">;
  readonly clock: Clock;
  readonly version: string;
  readonly videoId: string;
  readonly page?: string | undefined;
  readonly userAgent?: string | undefined;
  /** Defaults to `navigator.clipboard.writeText`. */
  readonly copyText?: (text: string) => Promise<void>;
  readonly logLimit?: number;
  readonly toastMs?: number;
}

/** A mounted error UI. */
export interface ErrorUi {
  /** Shows a toast; other parts of the player use it too (downloads). */
  readonly notify: Notify;
  /** Removes the UI; safe to call twice. */
  readonly dispose: Unsubscribe;
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** A wrench, so the button differs from the stats "i" (roadmap step 21). */
const WRENCH_PATH =
  "M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z";

function wrenchIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", WRENCH_PATH);
  svg.append(path);
  return svg;
}

async function clipboardWrite(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

function isEditable(target: EventTarget | undefined): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** Mounts the error UI into its slot. */
export function mountErrorUi(options: ErrorUiOptions): ErrorUi {
  const { slot, root, session, clock } = options;
  const doc = slot.ownerDocument;
  const toastMs = options.toastMs ?? TOAST_MS;
  const copyText = options.copyText ?? clipboardWrite;
  const ring = createRingBuffer<PlayerLogEntry>(options.logLimit ?? LOG_LIMIT);

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text?: string,
  ): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag);
    node.className = className;
    if (text !== undefined) {
      node.textContent = text;
    }
    return node;
  };
  const button = (className: string, text: string, label?: string): HTMLButtonElement => {
    const node = el("button", `bb-ui-button ${className}`, text);
    node.type = "button";
    if (label !== undefined) {
      node.setAttribute("aria-label", label);
    }
    return node;
  };

  const style = el("style", "bb-overlay-style", OVERLAY_CSS);

  const box = el("div", "bb-error");
  box.setAttribute("role", "alert");
  box.hidden = true;
  const title = el("p", "bb-error-title");
  const summary = el("p", "bb-error-summary");
  const details = el("ul", "bb-error-details");
  const retry = button("bb-retry", "Retry");
  const openLog = button("bb-error-log", "Diagnostics");
  const boxButtons = el("div", "bb-error-buttons");
  boxButtons.append(retry, openLog);
  box.append(title, summary, details, boxButtons);

  const toasts = el("div", "bb-toasts");
  toasts.setAttribute("role", "status");
  toasts.setAttribute("aria-live", "polite");

  const toggle = button("bb-diag-toggle", "", "Diagnostics");
  toggle.title = "Diagnostics (d)";
  toggle.append(wrenchIcon(doc));
  toggle.setAttribute("aria-expanded", "false");

  const panel = el("section", "bb-diag");
  panel.setAttribute("aria-label", "Diagnostics");
  panel.hidden = true;
  const head = el("div", "bb-diag-head");
  const copy = button("bb-diag-copy", "Copy details");
  const close = button("bb-diag-close", "×", "Close diagnostics");
  head.append(el("p", "bb-diag-title", "Diagnostics"), copy, close);
  const note = el("p", "bb-diag-note");
  note.setAttribute("aria-live", "polite");
  const text = el("textarea", "bb-diag-text");
  text.readOnly = true;
  text.hidden = true;
  text.setAttribute("aria-label", "Diagnostics report");
  const list = el("ol", "bb-diag-log");
  panel.append(head, note, text, list);

  const nodes = [style, box, toasts, toggle, panel];
  slot.append(...nodes);

  // Overlay.
  let shown: { action: ShowErrorAction; at: number } | undefined;
  let tick: unknown;
  let lastError: ShowErrorAction | undefined;
  const toastTimers = new Map<HTMLElement, unknown>();

  const stopTick = (): void => {
    if (tick !== undefined) {
      clock.clearTimeout(tick);
      tick = undefined;
    }
  };
  const renderOverlay = (): void => {
    if (shown === undefined) {
      return;
    }
    const model = overlayModel(shown.action, shown.at, clock.now());
    if (summary.textContent !== model.summary) {
      summary.textContent = model.summary;
    }
    stopTick();
    if (model.nextTickMs !== undefined) {
      tick = clock.setTimeout(() => {
        tick = undefined;
        renderOverlay();
      }, model.nextTickMs);
    }
  };
  const showOverlay = (action: ShowErrorAction): void => {
    shown = { action, at: clock.now() };
    const model = overlayModel(action, shown.at, shown.at);
    title.textContent = model.title;
    details.replaceChildren(...model.details.map((line) => el("li", "", line)));
    box.toggleAttribute("data-fatal", model.fatal);
    box.hidden = false;
    renderOverlay();
  };
  const hideOverlay = (): void => {
    shown = undefined;
    stopTick();
    box.hidden = true;
  };

  // Toasts.
  const removeToast = (node: HTMLElement): void => {
    const timer = toastTimers.get(node);
    if (timer !== undefined) {
      clock.clearTimeout(timer);
    }
    toastTimers.delete(node);
    node.remove();
  };
  const toast = (message: string, level: ToastLevel = "info"): void => {
    const node = el("p", "bb-toast", message);
    node.dataset["level"] = level;
    toasts.append(node);
    toastTimers.set(
      node,
      clock.setTimeout(() => {
        removeToast(node);
      }, toastMs),
    );
    while (toasts.children.length > MAX_TOASTS) {
      removeToast(toasts.firstElementChild as HTMLElement);
    }
  };

  // Diagnostics.
  let panelOpen = false;
  const entryNode = (entry: PlayerLogEntry): HTMLElement => {
    const node = el("li", "", formatEntry(entry));
    node.dataset["level"] = entry.level;
    return node;
  };
  const record = (entry: PlayerLogEntry): void => {
    ring.push(entry);
    if (!panelOpen) {
      return;
    }
    const stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 4;
    list.append(entryNode(entry));
    while (list.children.length > ring.capacity) {
      list.firstElementChild?.remove();
    }
    if (stick) {
      list.scrollTop = list.scrollHeight;
    }
  };
  const setPanel = (open: boolean): void => {
    panelOpen = open;
    panel.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    note.textContent = "";
    text.hidden = true;
    text.value = "";
    if (open) {
      list.replaceChildren(...ring.items().map(entryNode));
      list.scrollTop = list.scrollHeight;
    }
  };
  const report = (): string =>
    buildReport({
      version: options.version,
      videoId: options.videoId,
      page: options.page,
      userAgent: options.userAgent,
      now: clock.now(),
      state: session.state(),
      lastError,
      log: ring.items(),
    });
  const onCopy = async (): Promise<void> => {
    const value = report();
    try {
      await copyText(value);
      note.textContent = COPY_OK;
      text.hidden = true;
    } catch {
      note.textContent = COPY_DENIED;
      text.value = value;
      text.hidden = false;
      text.select();
    }
  };

  // Listeners.
  const onRetry = (): void => {
    const position = session.state().position;
    hideOverlay();
    session.retry();
    toast(`Retrying at ${formatTime(position)}`);
    root.focus({ preventScroll: true });
  };
  const onToggle = (): void => {
    setPanel(!panelOpen);
  };
  const onOpen = (): void => {
    setPanel(true);
  };
  const onClose = (): void => {
    setPanel(false);
    root.focus({ preventScroll: true });
  };
  const onCopyClick = (): void => {
    void onCopy();
  };
  const onKeyDown = (event: Event): void => {
    const key = event as KeyboardEvent;
    if (key.ctrlKey || key.metaKey || key.altKey) {
      return;
    }
    const target = key.composedPath()[0] ?? key.target ?? undefined;
    if (isEditable(target)) {
      return;
    }
    if (shortcutKey(key) === "d") {
      setPanel(!panelOpen);
    } else if (key.key === "Escape" && panelOpen) {
      onClose();
    } else {
      return;
    }
    key.preventDefault();
    key.stopPropagation();
  };

  retry.addEventListener("click", onRetry);
  openLog.addEventListener("click", onOpen);
  toggle.addEventListener("click", onToggle);
  close.addEventListener("click", onClose);
  copy.addEventListener("click", onCopyClick);
  root.addEventListener("keydown", onKeyDown);

  const unsubscribes = [
    session.on("log", record),
    session.on("error", (action) => {
      lastError = action;
      record({
        at: clock.now(),
        level: action.fatal ? "error" : "warn",
        message: `Shown: ${action.summary}`,
      });
      if (viewFor(action) === "overlay") {
        showOverlay(action);
      } else {
        hideOverlay();
        toast(action.summary);
      }
    }),
    session.on("errorCleared", hideOverlay),
  ];

  const dispose = (): void => {
    for (const unsubscribe of unsubscribes.splice(0)) {
      unsubscribe();
    }
    stopTick();
    for (const node of [...toastTimers.keys()]) {
      removeToast(node);
    }
    retry.removeEventListener("click", onRetry);
    openLog.removeEventListener("click", onOpen);
    toggle.removeEventListener("click", onToggle);
    close.removeEventListener("click", onClose);
    copy.removeEventListener("click", onCopyClick);
    root.removeEventListener("keydown", onKeyDown);
    for (const node of nodes) {
      node.remove();
    }
  };
  return { notify: toast, dispose };
}
