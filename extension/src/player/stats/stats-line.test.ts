import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlayerStats } from "../types";
import { HEALTH_LABELS, UPGRADE_SAMPLES } from "./health";
import { mountStatsLine, STATS_KEY } from "./stats-line";

function stats(patch: Partial<PlayerStats> = {}): PlayerStats {
  return {
    estimatedBandwidth: 4_200_000,
    streamBandwidth: 1_900_000,
    width: 1280,
    height: 720,
    currentTime: 10,
    bufferedAhead: 24.4,
    buffered: [{ start: 0, end: 34.4 }],
    ...patch,
  };
}

function setup(visible = true) {
  const box = document.createElement("div");
  const slot = document.createElement("div");
  document.body.append(box, slot);
  let listener: ((value: PlayerStats) => void) | undefined;
  const unsubscribe = vi.fn();
  const onVisibleChange = vi.fn<(visible: boolean) => void>();
  const stop = mountStatsLine({
    slot,
    keyTarget: box,
    subscribe: (next) => {
      listener = next;
      return unsubscribe;
    },
    visible,
    onVisibleChange,
  });
  const q = (selector: string): HTMLElement => {
    const node = slot.querySelector<HTMLElement>(selector);
    if (node === null) {
      throw new Error(`missing ${selector}`);
    }
    return node;
  };
  return {
    box,
    slot,
    stop,
    unsubscribe,
    onVisibleChange,
    q,
    emit: (value: PlayerStats) => listener?.(value),
  };
}

function press(target: Element, key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("mountStatsLine", () => {
  it("renders its styles and a measuring state before the first sample", () => {
    const t = setup();
    expect(t.slot.querySelector("style")?.textContent).toContain(".bb-stats");
    expect(t.q(".bb-health").textContent).toBe("… Measuring");
    expect(t.q(".bb-health").dataset["level"]).toBe("unknown");
    expect(t.q(".bb-health").getAttribute("aria-live")).toBe("polite");
  });

  it("shows buffer, speed, quality and health", () => {
    const t = setup();
    for (let i = 0; i < UPGRADE_SAMPLES; i++) {
      t.emit(stats());
    }
    expect(t.q(".bb-stats-ahead").textContent).toBe("Buffer 24 s");
    expect(t.q(".bb-stats-speed").textContent).toBe("↓ 4.2 Mbit/s");
    expect(t.q(".bb-stats-quality").textContent).toBe("720p · 1.9 Mbit/s");
    expect(t.q(".bb-health").textContent).toBe("✓ Good");
    expect(t.q(".bb-health-hint").textContent).toBe("");
  });

  it("shows a frame rate above 30 in the quality", () => {
    const t = setup();
    t.emit(stats({ frameRate: 60 }));
    expect(t.q(".bb-stats-quality").textContent).toBe("720p60 · 1.9 Mbit/s");
    t.emit(stats({ frameRate: 30 }));
    expect(t.q(".bb-stats-quality").textContent).toBe("720p · 1.9 Mbit/s");
  });

  it("shows the server only when the video has a backup one", () => {
    const t = setup();
    t.emit(stats());
    expect(t.q(".bb-stats-server").hidden).toBe(true);
    const server = {
      active: "backup",
      host: "vd9.okcdn.ru",
      mainHost: "vd1.okcdn.ru",
      backupHost: "vd9.okcdn.ru",
      manual: false,
    } as const;
    t.emit(stats({ server }));
    expect(t.q(".bb-stats-server").hidden).toBe(false);
    expect(t.q(".bb-stats-server").textContent).toBe("Backup server");
    expect(t.q(".bb-stats-server").title).toBe("vd9.okcdn.ru");
  });

  it("shows the hint when downloads are slower than playback", () => {
    const t = setup();
    for (let i = 0; i < UPGRADE_SAMPLES; i++) {
      t.emit(stats({ estimatedBandwidth: 1_000_000 }));
    }
    expect(t.q(".bb-health").dataset["level"]).toBe("red");
    expect(t.q(".bb-health").textContent).toBe(`✕ ${HEALTH_LABELS.red.text}`);
    expect(t.q(".bb-health-hint").textContent).toBe(HEALTH_LABELS.red.hint);
    t.emit(stats({ estimatedBandwidth: 1_000_000 }));
    expect(t.q(".bb-health").textContent).toBe(`✕ ${HEALTH_LABELS.red.text}`);
  });

  it("toggles with the button and saves the choice", () => {
    const t = setup();
    const body = t.q(".bb-stats-body");
    const toggle = t.q(".bb-stats-toggle");
    expect(body.hidden).toBe(false);
    expect(toggle.getAttribute("aria-label")).toBe("Hide stats");
    expect(toggle.title).toBe("Hide stats (i)");
    expect(toggle.hasAttribute("data-on")).toBe(true);
    toggle.click();
    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute("aria-label")).toBe("Show stats");
    expect(toggle.title).toBe("Show stats (i)");
    expect(toggle.hasAttribute("data-on")).toBe(false);
    expect(t.onVisibleChange).toHaveBeenLastCalledWith(false);
  });

  it("respects the setting at start", () => {
    const t = setup(false);
    expect(t.q(".bb-stats-body").hidden).toBe(true);
    expect(t.onVisibleChange).not.toHaveBeenCalled();
  });

  it("toggles with the key inside the player only", () => {
    const t = setup();
    const event = press(t.box, STATS_KEY.toUpperCase());
    expect(event.defaultPrevented).toBe(true);
    expect(t.onVisibleChange).toHaveBeenLastCalledWith(false);
    press(document.body, STATS_KEY);
    press(t.box, STATS_KEY, { ctrlKey: true });
    press(t.box, "x");
    expect(t.onVisibleChange).toHaveBeenCalledOnce();
  });

  it("leaves the key to text fields", () => {
    const t = setup();
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    const select = document.createElement("select");
    t.box.append(input, area, select);
    press(input, STATS_KEY);
    press(area, STATS_KEY);
    press(select, STATS_KEY);
    expect(t.onVisibleChange).not.toHaveBeenCalled();
    const button = document.createElement("button");
    t.box.append(button);
    press(button, STATS_KEY);
    expect(t.onVisibleChange).toHaveBeenCalledOnce();
  });

  it("stops listening when disposed", () => {
    const t = setup();
    t.stop();
    expect(t.unsubscribe).toHaveBeenCalledOnce();
    t.q(".bb-stats-toggle").click();
    press(t.box, STATS_KEY);
    expect(t.onVisibleChange).not.toHaveBeenCalled();
  });
});
