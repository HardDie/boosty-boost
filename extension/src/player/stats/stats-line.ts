import { serverLabel } from "../backup/messages";
import { shortcutKey } from "../keyboard";
import type { PlayerStats, Unsubscribe } from "../types";
import { formatBitrate, formatQuality, formatSeconds } from "./format";
import { HEALTH_LABELS, type HealthState, INITIAL_HEALTH, updateHealth } from "./health";

/** Key that shows or hides the stats line while the player has focus. */
export const STATS_KEY = "i";

/** Styles of the stats line; they live in the slot, inside the shadow root. */
export const STATS_CSS = `
.bb-stats { display: flex; align-items: center; gap: 4px 12px; flex-wrap: wrap;
  padding: var(--bb-space-2) 0 var(--bb-space-1); color: var(--bb-muted); font-size: 12px;
  font-variant-numeric: tabular-nums; }
.bb-stats-toggle { font: 600 12px/1 var(--bb-font); width: 24px; height: 24px; padding: 0;
  border-radius: 50%; border: 1px solid var(--bb-border-strong); background: transparent;
  color: var(--bb-muted); cursor: pointer;
  transition: color var(--bb-duration), background-color var(--bb-duration), border-color var(--bb-duration); }
.bb-stats-toggle:hover { color: var(--bb-text); border-color: var(--bb-muted); }
.bb-stats-toggle:focus-visible { outline: none; box-shadow: var(--bb-focus); }
.bb-stats-toggle[data-on] { background: var(--bb-chip); color: var(--bb-text); border-color: transparent; }
.bb-stats-body { display: contents; }
.bb-stats-body[hidden] { display: none; }
.bb-health { font-weight: 600; padding: 2px 8px; border-radius: var(--bb-radius-pill);
  background: var(--bb-chip); color: var(--bb-text); }
.bb-health[data-level="green"] { color: var(--bb-success); background: var(--bb-success-soft); }
.bb-health[data-level="yellow"] { color: var(--bb-warning); background: var(--bb-warning-soft); }
.bb-health[data-level="red"] { color: var(--bb-danger); background: var(--bb-danger-soft); }
.bb-health-hint { flex-basis: 100%; margin: 0; color: var(--bb-danger); }
.bb-health-hint[data-level="yellow"] { color: var(--bb-warning); }
.bb-health-hint:empty { display: none; }
`;

export interface StatsLineOptions {
  /** The `stats` slot of the player. */
  readonly slot: HTMLElement;
  /** The player box; {@link STATS_KEY} inside it toggles the line. */
  readonly keyTarget: EventTarget;
  /** Subscribes to the `stats` event of the session. */
  readonly subscribe: (listener: (stats: PlayerStats) => void) => Unsubscribe;
  /** The `showStats` setting at mount. */
  readonly visible: boolean;
  /** Saves `showStats` after the viewer toggled it. */
  readonly onVisibleChange: (visible: boolean) => void;
}

interface ElementLike {
  readonly tagName?: unknown;
  readonly isContentEditable?: unknown;
}

/** True when `target` is a text field that needs the key for itself. */
function isTextField(target: EventTarget | null): boolean {
  if (target === null) {
    return false;
  }
  const element = target as ElementLike;
  const tag = typeof element.tagName === "string" ? element.tagName.toLowerCase() : "";
  return (
    element.isContentEditable === true || tag === "textarea" || tag === "select" || tag === "input"
  );
}

function span(doc: Document, className: string): HTMLSpanElement {
  const node = doc.createElement("span");
  node.className = className;
  return node;
}

/**
 * Renders the stats line into `slot` (UC-05).
 * The toggle button stays visible; the numbers hide with `showStats`.
 */
export function mountStatsLine(options: StatsLineOptions): Unsubscribe {
  const { slot } = options;
  const doc = slot.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = STATS_CSS;

  const line = doc.createElement("div");
  line.className = "bb-stats";
  const toggle = doc.createElement("button");
  toggle.type = "button";
  toggle.className = "bb-stats-toggle";
  toggle.textContent = "i";

  const body = span(doc, "bb-stats-body");
  const health = span(doc, "bb-health");
  health.setAttribute("aria-live", "polite");
  const ahead = span(doc, "bb-stats-ahead");
  const speed = span(doc, "bb-stats-speed");
  const quality = span(doc, "bb-stats-quality");
  const server = span(doc, "bb-stats-server");
  server.hidden = true;
  const hint = doc.createElement("p");
  hint.className = "bb-health-hint";
  body.append(health, ahead, speed, quality, server, hint);
  line.append(toggle, body);
  slot.replaceChildren(style, line);

  let visible = options.visible;
  let state: HealthState = INITIAL_HEALTH;

  const renderVisible = (): void => {
    body.hidden = !visible;
    // The label says what a click does; the diagnostics wrench is a different button.
    const label = visible ? "Hide stats" : "Show stats";
    toggle.setAttribute("aria-label", label);
    toggle.title = `${label} (${STATS_KEY})`;
    toggle.toggleAttribute("data-on", visible);
  };

  const renderHealth = (): void => {
    const label = HEALTH_LABELS[state.level];
    const text = `${label.icon} ${label.text}`;
    // Only real changes, so a screen reader hears a level once.
    if (health.textContent !== text) {
      health.textContent = text;
    }
    health.dataset["level"] = state.level;
    hint.textContent = label.hint;
    hint.dataset["level"] = state.level;
  };

  const render = (stats: PlayerStats): void => {
    state = updateHealth(state, stats);
    renderHealth();
    ahead.textContent = `Buffer ${formatSeconds(stats.bufferedAhead)}`;
    speed.textContent = `↓ ${formatBitrate(state.speed)}`;
    speed.title = "Download speed";
    quality.textContent = formatQuality(stats.height, stats.streamBandwidth, stats.frameRate);
    server.hidden = stats.server === undefined;
    if (stats.server !== undefined) {
      server.textContent = `${serverLabel(stats.server.active)} server`;
      server.title = stats.server.host;
    }
  };

  const setVisible = (next: boolean): void => {
    visible = next;
    renderVisible();
    options.onVisibleChange(next);
  };

  const onClick = (): void => {
    setVisible(!visible);
  };
  const onKeyDown = (event: Event): void => {
    const key = event as KeyboardEvent;
    if (key.ctrlKey || key.metaKey || key.altKey || shortcutKey(key) !== STATS_KEY) {
      return;
    }
    if (isTextField(key.composedPath()[0] ?? key.target)) {
      return;
    }
    key.preventDefault();
    key.stopPropagation();
    setVisible(!visible);
  };

  renderVisible();
  renderHealth();
  toggle.addEventListener("click", onClick);
  options.keyTarget.addEventListener("keydown", onKeyDown);
  const unsubscribe = options.subscribe(render);
  return () => {
    unsubscribe();
    toggle.removeEventListener("click", onClick);
    options.keyTarget.removeEventListener("keydown", onKeyDown);
  };
}
