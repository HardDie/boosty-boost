import { describe, expect, it, type Mock, vi } from "vitest";

import {
  bindKeyboard,
  commandForKey,
  type KeyActions,
  type KeyInput,
  nextRate,
  PLAYBACK_RATES,
  shortcutKey,
} from "./keyboard";

function input(key: string, overrides: Partial<KeyInput> = {}): KeyInput {
  return {
    key,
    code: "",
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    target: null,
    ...overrides,
  };
}

function actions(): { [K in keyof KeyActions]: Mock<KeyActions[K]> } {
  return {
    togglePlay: vi.fn(),
    seekBy: vi.fn(),
    volumeBy: vi.fn(),
    toggleFullscreen: vi.fn(),
    toggleMute: vi.fn(),
    rateStep: vi.fn(),
  };
}

describe("commandForKey", () => {
  it("maps every shortcut", () => {
    expect(commandForKey(input(" "))).toEqual({ type: "togglePlay" });
    expect(commandForKey(input("K"))).toEqual({ type: "togglePlay" });
    expect(commandForKey(input("ArrowLeft"))).toEqual({ type: "seekBy", seconds: -5 });
    expect(commandForKey(input("ArrowRight"))).toEqual({ type: "seekBy", seconds: 5 });
    expect(commandForKey(input("j"))).toEqual({ type: "seekBy", seconds: -10 });
    expect(commandForKey(input("l"))).toEqual({ type: "seekBy", seconds: 10 });
    expect(commandForKey(input("ArrowUp"))).toEqual({ type: "volumeBy", delta: 0.05 });
    expect(commandForKey(input("ArrowDown"))).toEqual({ type: "volumeBy", delta: -0.05 });
    expect(commandForKey(input("f"))).toEqual({ type: "toggleFullscreen" });
    expect(commandForKey(input("m"))).toEqual({ type: "toggleMute" });
    expect(commandForKey(input("<"))).toEqual({ type: "rateStep", direction: -1 });
    expect(commandForKey(input(">"))).toEqual({ type: "rateStep", direction: 1 });
  });

  it("ignores modifiers and unknown keys", () => {
    expect(commandForKey(input("f", { ctrlKey: true }))).toBeNull();
    expect(commandForKey(input("f", { metaKey: true }))).toBeNull();
    expect(commandForKey(input("f", { altKey: true }))).toBeNull();
    expect(commandForKey(input("x"))).toBeNull();
    expect(commandForKey(input("Enter"))).toBeNull();
    expect(commandForKey(input("toString"))).toBeNull();
  });

  it("leaves keys to focused controls that need them", () => {
    const range = document.createElement("input");
    range.type = "range";
    const text = document.createElement("input");
    const button = document.createElement("button");
    const editable = { isContentEditable: true } as unknown as EventTarget;
    expect(commandForKey(input("ArrowLeft", { target: range }))).toBeNull();
    expect(commandForKey(input("m", { target: range }))).toEqual({ type: "toggleMute" });
    expect(commandForKey(input("m", { target: text }))).toBeNull();
    expect(commandForKey(input(" ", { target: button }))).toBeNull();
    expect(commandForKey(input(" ", { target: button, pointerFocused: true }))).toEqual({
      type: "togglePlay",
    });
    expect(commandForKey(input("f", { target: button }))).toEqual({ type: "toggleFullscreen" });
    expect(commandForKey(input("f", { target: editable }))).toBeNull();
    expect(commandForKey(input("f", { target: document.createElement("textarea") }))).toBeNull();
    expect(commandForKey(input("f", { target: document.createElement("select") }))).toBeNull();
    expect(commandForKey(input("f", { target: window }))).toEqual({ type: "toggleFullscreen" });
  });
});

describe("shortcutKey", () => {
  it("uses the physical key on non-Latin layouts", () => {
    expect(shortcutKey(input("а", { code: "KeyF" }))).toBe("f");
    expect(shortcutKey(input("А", { code: "KeyF", shiftKey: true }))).toBe("f");
    expect(shortcutKey(input("כ", { code: "KeyF" }))).toBe("f");
    expect(shortcutKey(input("Б", { code: "Comma", shiftKey: true }))).toBe("<");
    expect(shortcutKey(input("Ю", { code: "Period", shiftKey: true }))).toBe(">");
    expect(shortcutKey(input("б", { code: "Comma" }))).toBe("б");
    expect(commandForKey(input("а", { code: "KeyF" }))).toEqual({ type: "toggleFullscreen" });
  });

  it("keeps the typed letter on Latin layouts", () => {
    expect(shortcutKey(input("F", { code: "KeyY" }))).toBe("f");
    expect(shortcutKey(input("u", { code: "KeyF" }))).toBe("u");
    expect(shortcutKey(input(",", { code: "KeyM" }))).toBe(",");
    expect(shortcutKey(input("ArrowUp", { code: "ArrowUp" }))).toBe("ArrowUp");
  });
});

describe("nextRate", () => {
  it("steps through the list and stops at its ends", () => {
    expect(nextRate(1, 1)).toBe(1.25);
    expect(nextRate(1, -1)).toBe(0.75);
    expect(nextRate(1.1, 1)).toBe(1.25);
    expect(nextRate(1.1, -1)).toBe(1);
    expect(nextRate(4, 1)).toBe(4);
    expect(nextRate(0.25, -1)).toBe(0.25);
    expect(PLAYBACK_RATES[0]).toBe(0.25);
  });
});

describe("bindKeyboard", () => {
  it("runs commands for keys inside the element and stops them there", () => {
    const element = document.createElement("div");
    const button = document.createElement("button");
    element.append(button);
    document.body.append(element);
    const page = vi.fn();
    document.addEventListener("keydown", page);
    const a = actions();
    const off = bindKeyboard(element, a);

    const press = (key: string, target: Element = element): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };

    expect(press("k").defaultPrevented).toBe(true);
    press("ArrowRight");
    press("j");
    press("ArrowUp");
    press("f");
    press("m");
    press(">");
    expect(a.togglePlay).toHaveBeenCalledOnce();
    expect(a.seekBy.mock.calls).toEqual([[5], [-10]]);
    expect(a.volumeBy).toHaveBeenCalledWith(0.05);
    expect(a.toggleFullscreen).toHaveBeenCalledOnce();
    expect(a.toggleMute).toHaveBeenCalledOnce();
    expect(a.rateStep).toHaveBeenCalledWith(1);
    expect(page).not.toHaveBeenCalled();

    expect(press(" ", button).defaultPrevented).toBe(false);
    expect(press("x").defaultPrevented).toBe(false);
    expect(page).toHaveBeenCalledTimes(2);

    off();
    press("k");
    expect(a.togglePlay).toHaveBeenCalledOnce();
    document.removeEventListener("keydown", page);
    element.remove();
  });

  it("takes space from a button focused by mouse, not from one focused by keyboard", () => {
    const element = document.createElement("div");
    const clicked = document.createElement("button");
    const tabbed = document.createElement("button");
    element.append(clicked, tabbed);
    document.body.append(element);
    const a = actions();
    const off = bindKeyboard(element, a);
    const press = (key: string, target: Element): KeyboardEvent => {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      target.dispatchEvent(event);
      return event;
    };

    clicked.dispatchEvent(new Event("pointerdown", { bubbles: true }));
    clicked.focus();
    expect(press(" ", clicked).defaultPrevented).toBe(true);
    press("ArrowUp", clicked);
    expect(press(" ", clicked).defaultPrevented).toBe(true);
    expect(a.togglePlay).toHaveBeenCalledTimes(2);

    press("Tab", clicked);
    tabbed.focus();
    expect(press(" ", tabbed).defaultPrevented).toBe(false);
    expect(a.togglePlay).toHaveBeenCalledTimes(2);

    off();
    element.remove();
  });
});
