import { afterEach, describe, expect, it, vi } from "vitest";

import type { BoostyResult, VideoSource } from "../../boosty/types";
import type { DownloadResponse } from "../../download/protocol";
import type { DownloadRequester } from "./client";
import { DOWNLOAD_CSS, mountDownloadMenu, SUCCESS_MESSAGE_MS } from "./menu";

const VIDEO: VideoSource = {
  id: "v1",
  title: "",
  duration: 10,
  timeCode: 0,
  mp4: [
    { quality: "tiny", height: 144, url: "https://vd1.okcdn.ru/old-144" },
    { quality: "high", height: 720, url: "https://vd1.okcdn.ru/old-720" },
  ],
};

const FRESH: VideoSource = {
  ...VIDEO,
  mp4: [
    { quality: "tiny", height: 144, url: "https://vd1.okcdn.ru/new-144" },
    { quality: "high", height: 720, url: "https://vd1.okcdn.ru/new-720" },
  ],
};

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(
  options: {
    video?: VideoSource;
    refresh?: () => Promise<BoostyResult<VideoSource>>;
    reply?: () => Promise<DownloadResponse>;
  } = {},
) {
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const slot = document.createElement("div");
  shadow.append(slot);
  const refresh = vi.fn<() => Promise<BoostyResult<VideoSource>>>(
    options.refresh ?? (() => Promise.resolve({ ok: true, value: FRESH })),
  );
  const request = vi.fn<DownloadRequester>(
    options.reply ?? (() => Promise.resolve({ ok: true, downloadId: 1 })),
  );
  const dispose = mountDownloadMenu({
    slot,
    source: () => options.video ?? VIDEO,
    title: "Stream",
    refresh,
    request,
  });
  const q = (selector: string): HTMLElement => {
    const node = shadow.querySelector<HTMLElement>(selector);
    if (node === null) {
      throw new Error(`missing ${selector}`);
    }
    return node;
  };
  return {
    shadow,
    slot,
    refresh,
    request,
    dispose,
    toggle: () => q(".bb-download-toggle") as HTMLButtonElement,
    menu: () => q(".bb-download-menu"),
    message: () => q(".bb-download-message"),
    items: () => [...shadow.querySelectorAll<HTMLButtonElement>(".bb-download-item")],
  };
}

function key(target: Element, name: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = "";
});

describe("mountDownloadMenu", () => {
  it("adds a closed menu with its styles", () => {
    const t = setup();
    expect(t.slot.querySelector("style")?.textContent).toBe(DOWNLOAD_CSS);
    expect(t.toggle().getAttribute("aria-label")).toBe("Download");
    expect(t.toggle().getAttribute("aria-expanded")).toBe("false");
    expect(t.menu().hidden).toBe(true);
    expect(t.message().hidden).toBe(true);
  });

  it("adds nothing without MP4 files", () => {
    const t = setup({ video: { ...VIDEO, mp4: [] } });
    expect(t.slot.childElementCount).toBe(0);
    t.dispose();
  });

  it("lists qualities highest first and focuses the first", () => {
    const t = setup();
    t.toggle().click();
    expect(t.menu().hidden).toBe(false);
    expect(t.toggle().getAttribute("aria-expanded")).toBe("true");
    expect(t.items().map((item) => item.textContent)).toEqual(["720p", "144p"]);
    expect(t.shadow.activeElement).toBe(t.items()[0]);
    t.toggle().click();
    expect(t.menu().hidden).toBe(true);
  });

  it("downloads the fresh link of the chosen quality", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.toggle().click();
    t.items()[1]?.click();
    expect(t.message().textContent).toBe("Getting a fresh link…");
    expect(t.items().every((item) => item.disabled)).toBe(true);
    await vi.waitFor(() => {
      expect(t.message().textContent).toBe("Download started: Stream [144p].mp4");
    });
    expect(t.refresh).toHaveBeenCalledTimes(1);
    expect(t.request).toHaveBeenCalledTimes(1);
    expect(t.request).toHaveBeenCalledWith({
      url: "https://vd1.okcdn.ru/new-144",
      filename: "Stream [144p].mp4",
    });
    expect(t.menu().hidden).toBe(true);
    expect(t.message().hasAttribute("data-error")).toBe(false);
    vi.advanceTimersByTime(SUCCESS_MESSAGE_MS);
    expect(t.message().hidden).toBe(true);
  });

  it("ignores clicks while a download is being prepared", async () => {
    const pending = deferred<BoostyResult<VideoSource>>();
    const t = setup({ refresh: () => pending.promise });
    t.toggle().click();
    const [item] = t.items();
    item?.click();
    item?.click();
    t.toggle().click();
    expect(t.menu().hidden).toBe(false);
    pending.resolve({ ok: true, value: FRESH });
    await vi.waitFor(() => {
      expect(t.menu().hidden).toBe(true);
    });
    expect(t.refresh).toHaveBeenCalledTimes(1);
    expect(t.request).toHaveBeenCalledTimes(1);
  });

  it("shows a failed refresh and starts nothing", async () => {
    const t = setup({
      refresh: () => Promise.resolve({ ok: false, error: { kind: "network", message: "offline" } }),
    });
    t.toggle().click();
    t.items()[0]?.click();
    await vi.waitFor(() => {
      expect(t.message().textContent).toBe("Fresh link failed: Network error: offline");
    });
    expect(t.message().hasAttribute("data-error")).toBe(true);
    expect(t.request).not.toHaveBeenCalled();
    t.toggle().click();
    expect(t.message().hidden).toBe(true);
    expect(t.message().hasAttribute("data-error")).toBe(false);
  });

  it("shows a refused download", async () => {
    const t = setup({
      reply: () => Promise.resolve({ ok: false, error: "Download refused: unknown sender" }),
    });
    t.toggle().click();
    t.items()[0]?.click();
    await vi.waitFor(() => {
      expect(t.message().textContent).toBe("Download refused: unknown sender");
    });
  });

  it("moves with arrows, closes on Escape, and keeps keys from the player", () => {
    const t = setup();
    const player = vi.fn();
    t.slot.addEventListener("keydown", player);
    t.toggle().click();
    const [first, second] = t.items();
    if (first === undefined || second === undefined) {
      throw new Error("no items");
    }
    expect(key(first, "ArrowDown").defaultPrevented).toBe(true);
    expect(t.shadow.activeElement).toBe(second);
    key(second, "ArrowDown");
    expect(t.shadow.activeElement).toBe(first);
    key(first, "ArrowUp");
    expect(t.shadow.activeElement).toBe(second);
    expect(player).not.toHaveBeenCalled();
    expect(key(second, "k").defaultPrevented).toBe(false);
    expect(player).toHaveBeenCalledTimes(1);
    key(second, "Escape");
    expect(t.menu().hidden).toBe(true);
    expect(t.shadow.activeElement).toBe(t.toggle());
    expect(key(t.toggle(), "ArrowDown").defaultPrevented).toBe(false);
  });

  it("closes on a click outside, not inside", () => {
    const t = setup();
    t.toggle().click();
    t.items()[0]?.dispatchEvent(new Event("pointerdown", { bubbles: true, composed: true }));
    expect(t.menu().hidden).toBe(false);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(t.menu().hidden).toBe(true);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    expect(t.menu().hidden).toBe(true);
  });

  it("removes itself and its listeners", async () => {
    vi.useFakeTimers();
    const t = setup();
    t.toggle().click();
    t.items()[0]?.click();
    await vi.waitFor(() => {
      expect(t.message().textContent).toMatch(/^Download started/);
    });
    t.dispose();
    expect(t.slot.childElementCount).toBe(0);
    document.body.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(SUCCESS_MESSAGE_MS);
  });
});
