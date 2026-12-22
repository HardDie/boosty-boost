import { themeCss, videoTokensCss } from "../shared/theme";

/**
 * Prepares Shaka's `controls.css` for our shadow root.
 * 1. `:root` variables move to `:host`; `:root` does not match in a shadow tree.
 * 2. `@font-face` rules go: no font requests to Google; system fonts instead.
 */
export function adaptShakaCss(css: string): string {
  return css.replace(/@font-face\s*\{[^}]*\}/g, "").replace(/:root\b/g, ":host");
}

/** Shaka UI variables mapped to our tokens (ADR 011). */
const SHAKA_THEME = `
:host {
  --shaka-font-family: var(--bb-font);
  --shaka-bg-menu: rgba(28, 28, 28, 0.94);
  --shaka-focus-ring-color: var(--bb-accent);
  --shaka-badge-active: var(--bb-accent);
  --shaka-thumb-color: #fff;
  --shaka-rate-preset-active: var(--bb-accent-soft);
  --shaka-rate-preset-border: var(--bb-accent);
}
.shaka-overflow-menu, .shaka-settings-menu {
  border-radius: var(--bb-radius-md); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.shaka-overflow-menu button, .shaka-settings-menu button {
  border-radius: var(--bb-radius-sm); transition: background-color var(--bb-duration);
}
.shaka-overflow-menu button:hover, .shaka-settings-menu button:hover,
.shaka-overflow-menu button:focus-visible, .shaka-settings-menu button:focus-visible {
  background: rgba(255, 255, 255, 0.12);
}
.shaka-settings-menu button[aria-selected="true"] span,
.shaka-settings-menu button[aria-selected="true"] .shaka-chosen-item { color: var(--bb-accent-text); }
.shaka-controls-button-panel button:hover, .shaka-controls-button-panel button:focus-visible {
  color: var(--bb-accent-text);
}
.shaka-tooltips-on > .shaka-tooltip:after, .shaka-tooltips-on > .shaka-tooltip-status:after {
  border-radius: var(--bb-radius-sm); background: rgba(28, 28, 28, 0.92); font-family: var(--bb-font);
}
.shaka-bottom-controls { padding-bottom: 2px; }
`;

/** Our styles; they load after Shaka's and the tokens. */
export const PLAYER_CSS = `
${themeCss(":host")}
${videoTokensCss(".bb-player")}
${SHAKA_THEME}
:host { all: initial; display: block; }
.bb-root { font: 14px/1.4 var(--bb-font); color: var(--bb-text); }
.bb-player {
  position: relative; box-sizing: border-box; width: 100%; aspect-ratio: 16 / 9;
  background: #000; outline: none; overflow: hidden; border-radius: var(--bb-radius-md);
  font-family: var(--bb-font);
}
.bb-player:fullscreen { border-radius: 0; }
.bb-player:focus-visible { box-shadow: inset 0 0 0 2px var(--bb-accent); }
.bb-player video { width: 100%; height: 100%; display: block; background: #000; }
.bb-cover {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: var(--bb-space-3); padding: var(--bb-space-4);
  background: #000 center / cover no-repeat; text-align: center;
}
.bb-cover::before {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(180deg, rgba(0, 0, 0, 0) 40%, rgba(0, 0, 0, 0.55) 100%);
}
.bb-cover[hidden] { display: none; }
.bb-cover-title {
  position: absolute; left: var(--bb-space-4); right: var(--bb-space-4); bottom: var(--bb-space-4);
  margin: 0; font-size: 16px; font-weight: 600; text-align: left; color: #fff;
  text-shadow: 0 1px 3px rgba(0, 0, 0, 0.8);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.bb-cover-title:empty { display: none; }
.bb-start {
  position: relative; width: 72px; height: 72px; border-radius: 50%; border: 0; cursor: pointer;
  display: flex; align-items: center; justify-content: center; padding: 0;
  background: rgba(0, 0, 0, 0.55); color: #fff; font-size: 0;
  transition: background-color var(--bb-duration), transform var(--bb-duration);
}
.bb-start::before {
  content: ""; margin-left: 6px; border-style: solid; border-width: 14px 0 14px 24px;
  border-color: transparent transparent transparent currentColor;
}
.bb-start:hover { background: var(--bb-accent-strong); transform: scale(1.05); }
.bb-start:focus-visible { outline: none; background: var(--bb-accent-strong); box-shadow: 0 0 0 3px #fff; }
.bb-slot-overlay { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.bb-slot-overlay > * { pointer-events: auto; }
.bb-slot-actions {
  position: absolute; top: var(--bb-space-2); right: var(--bb-space-2); z-index: 4;
  display: flex; gap: var(--bb-space-2);
}
.bb-bar {
  display: flex; align-items: center; gap: var(--bb-space-2); padding: var(--bb-space-1) 0;
  color: var(--bb-muted); flex-wrap: wrap; font-size: 13px;
}
.bb-bar button {
  font: 500 12px/1.4 var(--bb-font); padding: 4px 10px; cursor: pointer;
  color: var(--bb-muted); background: transparent; border: 1px solid var(--bb-border);
  border-radius: var(--bb-radius-md);
  transition: color var(--bb-duration), background-color var(--bb-duration), border-color var(--bb-duration);
}
.bb-bar button:hover { color: var(--bb-text); background: var(--bb-surface-hover); }
.bb-bar button:focus-visible { outline: none; color: var(--bb-text); box-shadow: var(--bb-focus); }
.bb-bar .bb-original { margin-left: auto; border-color: transparent; }
.bb-server[data-server="backup"] { color: var(--bb-accent-text); border-color: var(--bb-accent); }
`;
