import { afterEach, describe, expect, it, vi } from "vitest";

import { FakeClock } from "../../storage/test-clock";
import { createEmitter } from "../emitter";
import type { PlayerEvents, PlayerState } from "../types";
import { COPY_DENIED, COPY_OK, MAX_TOASTS, mountErrorUi, TOAST_MS } from "./error-ui";
import { showError } from "./fixtures";

function setup(copyText?: (text: string) => Promise<void>) {
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const root = document.createElement("div");
  root.tabIndex = 0;
  const slot = document.createElement("div");
  root.append(slot);
  shadow.append(root);
  const clock = new FakeClock(Date.UTC(2026, 11, 22, 10, 0, 0));
  const events = createEmitter<PlayerEvents>();
  const state: PlayerState = {
    started: true,
    phase: "recovering",
    buffering: false,
    stream: "dash",
    position: 83,
  };
  const retry = vi.fn();
  const ui = mountErrorUi({
    slot,
    root,
    session: { on: events.on.bind(events), retry, state: () => state },
    clock,
    version: "1.2.3",
    videoId: "vid-1",
    page: "https://boosty.to/a/posts/b",
    ...(copyText === undefined ? {} : { copyText }),
    logLimit: 3,
  });
  const q = (selector: string): HTMLElement => {
    const node = shadow.querySelector<HTMLElement>(selector);
    if (node === null) {
      throw new Error(`no ${selector}`);
    }
    return node;
  };
  return { shadow, root, slot, clock, events, retry, unmount: ui.dispose, notify: ui.notify, q };
}

function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("mountErrorUi", () => {
  it("starts with nothing visible", () => {
    const t = setup();
    expect(t.q(".bb-error").hidden).toBe(true);
    expect(t.q(".bb-error").getAttribute("role")).toBe("alert");
    expect(t.q(".bb-toasts").getAttribute("aria-live")).toBe("polite");
    expect(t.q(".bb-diag").hidden).toBe(true);
  });

  it("shows the overlay with a live countdown and details", () => {
    const t = setup();
    t.events.emit(
      "error",
      showError({
        details: { retryInMs: 4000, attempt: 3, maxAttempts: 10, httpStatus: 503, host: "cdn" },
      }),
    );
    const box = t.q(".bb-error");
    const summary = t.q(".bb-error-summary");
    expect(box.hidden).toBe(false);
    expect(box.hasAttribute("data-fatal")).toBe(false);
    expect(summary.textContent).toBe("Network lost, retrying in 4 s (attempt 3 of 10)");
    expect(t.q(".bb-error-details").textContent).toContain("HTTP status: 503");
    expect(t.q(".bb-error-details").textContent).toContain("Host: cdn");
    t.clock.advance(1000);
    expect(summary.textContent).toBe("Network lost, retrying in 3 s (attempt 3 of 10)");
    t.clock.advance(3000);
    expect(summary.textContent).toBe("Network lost, retrying now (attempt 3 of 10)");
    expect(t.clock.pendingTimers).toBe(0);
    t.events.emit("errorCleared", undefined);
    expect(box.hidden).toBe(true);
  });

  it("marks fatal errors; Retry keeps the position", () => {
    const t = setup();
    t.events.emit(
      "error",
      showError({ fatal: true, nextStep: "giveUp", details: { attempt: 10 } }),
    );
    const box = t.q(".bb-error");
    expect(box.hasAttribute("data-fatal")).toBe(true);
    expect(t.q(".bb-error-title").textContent).toBe("Playback stopped");
    t.q(".bb-retry").click();
    expect(t.retry).toHaveBeenCalledOnce();
    expect(box.hidden).toBe(true);
    expect(t.q(".bb-toasts").textContent).toBe("Retrying at 1:23");
    expect(t.shadow.activeElement).toBe(t.root);
  });

  it("shows non-fatal errors as toasts that hide", () => {
    const t = setup();
    t.events.emit("error", showError({ details: { retryInMs: 1000 } }));
    t.events.emit("error", showError({ kind: "media", nextStep: "skipSegment" }));
    expect(t.q(".bb-error").hidden).toBe(true);
    const toasts = t.q(".bb-toasts");
    expect(toasts.children).toHaveLength(1);
    expect(toasts.textContent).toMatch(/Skipped a broken part/);
    t.clock.advance(TOAST_MS);
    expect(toasts.children).toHaveLength(0);
  });

  it("keeps a few toasts at once", () => {
    const t = setup();
    for (let i = 0; i < MAX_TOASTS + 2; i++) {
      t.events.emit("error", showError({ kind: "offline", nextStep: "waitForNetwork" }));
    }
    expect(t.q(".bb-toasts").children).toHaveLength(MAX_TOASTS);
    expect(t.clock.pendingTimers).toBe(MAX_TOASTS);
  });

  it("shows toasts from other parts of the player", () => {
    const t = setup();
    t.notify("Download started: a.mp4", "info");
    t.notify("Download refused", "error");
    const toasts = [...t.q(".bb-toasts").children] as HTMLElement[];
    expect(toasts.map((node) => node.textContent)).toEqual([
      "Download started: a.mp4",
      "Download refused",
    ]);
    expect(toasts.map((node) => node.dataset["level"])).toEqual(["info", "error"]);
    t.clock.advance(TOAST_MS);
    expect(t.q(".bb-toasts").children).toHaveLength(0);
  });

  it("marks the diagnostics button with a wrench, not the stats i", () => {
    const t = setup();
    const toggle = t.q(".bb-diag-toggle");
    expect(toggle.getAttribute("aria-label")).toBe("Diagnostics");
    expect(toggle.title).toBe("Diagnostics (d)");
    expect(toggle.textContent).toBe("");
    expect(toggle.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("toggles the diagnostics panel with the button and keys", () => {
    const t = setup();
    const panel = t.q(".bb-diag");
    const toggle = t.q(".bb-diag-toggle");
    toggle.click();
    expect(panel.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    toggle.click();
    expect(panel.hidden).toBe(true);
    const event = press(t.root, "d");
    expect(event.defaultPrevented).toBe(true);
    expect(panel.hidden).toBe(false);
    press(t.root, "Escape");
    expect(panel.hidden).toBe(true);
    expect(press(t.root, "Escape").defaultPrevented).toBe(false);
    expect(press(t.root, "d", { ctrlKey: true }).defaultPrevented).toBe(false);
    expect(press(t.root, "x").defaultPrevented).toBe(false);
    press(t.root, "D");
    expect(panel.hidden).toBe(false);
    t.q(".bb-diag-close").click();
    expect(panel.hidden).toBe(true);
  });

  it("ignores d typed into a text field", () => {
    const t = setup();
    const input = document.createElement("input");
    t.root.append(input);
    press(input, "d");
    expect(t.q(".bb-diag").hidden).toBe(true);
  });

  it("opens the panel from the overlay and lists recent events", () => {
    const t = setup();
    t.events.emit("log", { at: t.clock.now(), level: "info", message: "one" });
    t.events.emit("error", showError({ fatal: true, nextStep: "giveUp" }));
    t.q(".bb-error-log").click();
    const list = t.q(".bb-diag-log");
    expect(list.children).toHaveLength(2);
    expect(list.children[1]?.getAttribute("data-level")).toBe("error");
    expect(list.children[1]?.textContent).toMatch(/Shown: /);
    t.events.emit("log", { at: t.clock.now(), level: "warn", message: "two" });
    t.events.emit("log", { at: t.clock.now(), level: "info", message: "three" });
    expect(list.children).toHaveLength(3);
    expect(list.textContent).not.toContain("one");
    expect(list.lastElementChild?.textContent).toMatch(/INFO {2}three$/);
  });

  it("copies a masked report", async () => {
    const copy = vi.fn(() => Promise.resolve());
    const t = setup(copy);
    t.events.emit("log", { at: 0, level: "warn", message: "GET https://cdn/?id=1&sig=SECRET" });
    t.q(".bb-diag-toggle").click();
    t.q(".bb-diag-copy").click();
    await Promise.resolve();
    const [text] = copy.mock.calls[0] as unknown as [string];
    expect(text).toContain("Extension: 1.2.3");
    expect(text).toContain("Video: vid-1");
    expect(text).toContain("sig=***");
    expect(text).not.toContain("SECRET");
    expect(t.q(".bb-diag-note").textContent).toBe(COPY_OK);
    expect((t.q(".bb-diag-text") as HTMLTextAreaElement).hidden).toBe(true);
  });

  it("never copies the viewer's token (roadmap step 26)", async () => {
    const token = "eyJfake.viewer.token";
    const copy = vi.fn(() => Promise.resolve());
    const t = setup(copy);
    t.events.emit("log", {
      at: 0,
      level: "warn",
      message: `GET /post Authorization: Bearer ${token}`,
    });
    t.events.emit("log", { at: 1, level: "warn", message: `headers {"authorization":"${token}"}` });
    t.events.emit(
      "error",
      showError({ details: { detail: `Failed with Authorization: ${token}` } }),
    );
    t.q(".bb-diag-toggle").click();
    t.q(".bb-diag-copy").click();
    await Promise.resolve();
    const [text] = copy.mock.calls[0] as unknown as [string];
    expect(text).toContain("Bearer ***");
    expect(text).not.toContain(token);
    expect(t.q(".bb-diag-log").textContent).not.toContain(token);
  });

  it("shows the report to copy by hand when the clipboard is denied", async () => {
    const t = setup(() => Promise.reject(new Error("denied")));
    t.events.emit("error", showError({ details: { retryInMs: 1000 } }));
    t.q(".bb-diag-toggle").click();
    t.q(".bb-diag-copy").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(t.q(".bb-diag-note").textContent).toBe(COPY_DENIED);
    const text = t.q(".bb-diag-text") as HTMLTextAreaElement;
    expect(text.hidden).toBe(false);
    expect(text.value).toContain("Last error: Network lost");
  });

  it("uses navigator.clipboard by default", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const t = setup();
    t.q(".bb-diag-toggle").click();
    t.q(".bb-diag-copy").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(writeText).toHaveBeenCalledOnce();
    expect(t.q(".bb-diag-note").textContent).toBe(COPY_OK);
  });

  it("removes itself and its timers", () => {
    const t = setup();
    t.events.emit("error", showError({ details: { retryInMs: 3000 } }));
    t.events.emit("error", showError({ kind: "offline", nextStep: "waitForNetwork" }));
    t.events.emit("error", showError({ details: { retryInMs: 3000 } }));
    t.unmount();
    expect(t.slot.children).toHaveLength(0);
    expect(t.clock.pendingTimers).toBe(0);
    press(t.root, "d");
    t.events.emit("error", showError({ details: { retryInMs: 3000 } }));
    expect(t.slot.children).toHaveLength(0);
  });
});
