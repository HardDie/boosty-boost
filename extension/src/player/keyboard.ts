import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE } from "../storage/settings";
import type { Unsubscribe } from "./types";

/** Speeds of the menu and of `<` / `>`; within the storage limits. */
export const PLAYBACK_RATES: readonly number[] = [
  MIN_PLAYBACK_RATE,
  0.5,
  0.75,
  1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  MAX_PLAYBACK_RATE,
];

/** Seek step of the arrow keys, seconds. */
export const SMALL_SEEK_SEC = 5;
/** Seek step of `j` and `l`, seconds. */
export const LARGE_SEEK_SEC = 10;
/** Volume step of the up and down arrows. */
export const VOLUME_STEP = 0.05;

/** What a key asks the player to do. */
export type KeyCommand =
  | { readonly type: "togglePlay" }
  | { readonly type: "seekBy"; readonly seconds: number }
  | { readonly type: "volumeBy"; readonly delta: number }
  | { readonly type: "toggleFullscreen" }
  | { readonly type: "toggleMute" }
  | { readonly type: "rateStep"; readonly direction: 1 | -1 };

/** The parts of a `KeyboardEvent` that decide the command. */
export interface KeyInput {
  readonly key: string;
  /** Physical key, for example `KeyF`; used on non-Latin layouts. */
  readonly code: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly target: EventTarget | null;
  /** The target got focus from a mouse or touch, not from the keyboard. */
  readonly pointerFocused?: boolean;
}

/** Player actions behind the commands. */
export interface KeyActions {
  togglePlay(): void;
  seekBy(seconds: number): void;
  volumeBy(delta: number): void;
  toggleFullscreen(): void;
  toggleMute(): void;
  rateStep(direction: 1 | -1): void;
}

const ARROWS = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);

const COMMANDS: Readonly<Record<string, KeyCommand>> = {
  " ": { type: "togglePlay" },
  k: { type: "togglePlay" },
  ArrowLeft: { type: "seekBy", seconds: -SMALL_SEEK_SEC },
  ArrowRight: { type: "seekBy", seconds: SMALL_SEEK_SEC },
  j: { type: "seekBy", seconds: -LARGE_SEEK_SEC },
  l: { type: "seekBy", seconds: LARGE_SEEK_SEC },
  ArrowUp: { type: "volumeBy", delta: VOLUME_STEP },
  ArrowDown: { type: "volumeBy", delta: -VOLUME_STEP },
  f: { type: "toggleFullscreen" },
  m: { type: "toggleMute" },
  "<": { type: "rateStep", direction: -1 },
  ">": { type: "rateStep", direction: 1 },
};

const NON_LATIN_LETTER = /^(?!\p{Script=Latin})\p{L}$/u;

/**
 * The key as typed, letters in lower case.
 * A non-Latin letter (Russian `а` on the F key) becomes the US key at that place.
 * Latin layouts such as Dvorak and AZERTY keep their own letters.
 */
export function shortcutKey(event: Pick<KeyInput, "key" | "code" | "shiftKey">): string {
  const { key, code, shiftKey } = event;
  if (NON_LATIN_LETTER.test(key)) {
    if (/^Key[A-Z]$/.test(code)) {
      return code.slice(3).toLowerCase();
    }
    if (shiftKey && (code === "Comma" || code === "Period")) {
      return code === "Comma" ? "<" : ">";
    }
  }
  return key.length === 1 ? key.toLowerCase() : key;
}

interface ElementLike {
  readonly tagName?: unknown;
  readonly type?: unknown;
  readonly isContentEditable?: unknown;
}

/** True when the focused control needs `key` for itself. */
function controlOwnsKey(target: EventTarget | null, key: string, pointerFocused: boolean): boolean {
  if (target === null) {
    return false;
  }
  const element = target as ElementLike;
  const tag = typeof element.tagName === "string" ? element.tagName.toLowerCase() : "";
  if (element.isContentEditable === true || tag === "textarea" || tag === "select") {
    return true;
  }
  if (tag === "input") {
    // Sliders (seek bar, volume) move with arrows; other keys are ours.
    return element.type !== "range" || ARROWS.has(key);
  }
  // Space clicks a button reached by keyboard; after a mouse click it is ours.
  return tag === "button" && key === " " && !pointerFocused;
}

/** The command for a key press, or null when the key is not ours. */
export function commandForKey(input: KeyInput): KeyCommand | null {
  if (input.ctrlKey || input.metaKey || input.altKey) {
    return null;
  }
  const key = shortcutKey(input);
  const command = Object.hasOwn(COMMANDS, key) ? COMMANDS[key] : undefined;
  if (command === undefined || controlOwnsKey(input.target, key, input.pointerFocused === true)) {
    return null;
  }
  return command;
}

/** The next speed of {@link PLAYBACK_RATES} up or down from `current`. */
export function nextRate(
  current: number,
  direction: 1 | -1,
  rates: readonly number[] = PLAYBACK_RATES,
): number {
  const sorted = [...rates].sort((a, b) => a - b);
  if (direction === 1) {
    return sorted.find((rate) => rate > current + 1e-9) ?? current;
  }
  return sorted.reverse().find((rate) => rate < current - 1e-9) ?? current;
}

export function runCommand(command: KeyCommand, actions: KeyActions): void {
  switch (command.type) {
    case "togglePlay":
      actions.togglePlay();
      break;
    case "seekBy":
      actions.seekBy(command.seconds);
      break;
    case "volumeBy":
      actions.volumeBy(command.delta);
      break;
    case "toggleFullscreen":
      actions.toggleFullscreen();
      break;
    case "toggleMute":
      actions.toggleMute();
      break;
    case "rateStep":
      actions.rateStep(command.direction);
      break;
  }
}

/**
 * Handles shortcuts for key presses inside `element` only.
 * Handled keys do not reach the page; other keys pass through.
 */
export function bindKeyboard(element: HTMLElement, actions: KeyActions): Unsubscribe {
  const doc = element.ownerDocument;
  let lastInputWasPointer = false;
  let pointerFocused: EventTarget | null = null;
  const onPointerInput = (): void => {
    lastInputWasPointer = true;
  };
  const onKeyInput = (): void => {
    lastInputWasPointer = false;
  };
  // Also covers focus set by script after a click (Shaka's fullscreen button).
  const onFocusIn = (event: Event): void => {
    pointerFocused = lastInputWasPointer ? event.target : null;
  };
  const onKeyDown = (event: Event): void => {
    const keyEvent = event as KeyboardEvent;
    const target = keyEvent.composedPath()[0] ?? keyEvent.target;
    const command = commandForKey({
      key: keyEvent.key,
      code: keyEvent.code,
      shiftKey: keyEvent.shiftKey,
      ctrlKey: keyEvent.ctrlKey,
      metaKey: keyEvent.metaKey,
      altKey: keyEvent.altKey,
      target,
      pointerFocused: target !== null && target === pointerFocused,
    });
    if (command === null) {
      return;
    }
    keyEvent.preventDefault();
    keyEvent.stopPropagation();
    runCommand(command, actions);
  };
  // On the document, so Tab into the player counts as keyboard focus.
  doc.addEventListener("pointerdown", onPointerInput, true);
  doc.addEventListener("keydown", onKeyInput, true);
  element.addEventListener("focusin", onFocusIn);
  element.addEventListener("keydown", onKeyDown);
  return () => {
    doc.removeEventListener("pointerdown", onPointerInput, true);
    doc.removeEventListener("keydown", onKeyInput, true);
    element.removeEventListener("focusin", onFocusIn);
    element.removeEventListener("keydown", onKeyDown);
  };
}
