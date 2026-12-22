/**
 * Prepares Shaka's `controls.css` for our shadow root.
 * 1. `:root` variables move to `:host`; `:root` does not match in a shadow tree.
 * 2. `@font-face` rules go: no font requests to Google; system fonts instead.
 */
export function adaptShakaCss(css: string): string {
  return css.replace(/@font-face\s*\{[^}]*\}/g, "").replace(/:root\b/g, ":host");
}

/** Our styles; they load after Shaka's. */
export const PLAYER_CSS = `
:host { all: initial; display: block; --shaka-font-family: system-ui, sans-serif; }
.bb-root { font: 14px/1.4 system-ui, sans-serif; color: #fff; }
.bb-player {
  position: relative; box-sizing: border-box; width: 100%; aspect-ratio: 16 / 9;
  background: #000; outline: none; overflow: hidden;
}
.bb-player:focus-visible { box-shadow: 0 0 0 2px #4da3ff inset; }
.bb-player video { width: 100%; height: 100%; display: block; background: #000; }
.bb-cover {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 12px; padding: 16px;
  background: #000 center / contain no-repeat; text-align: center;
}
.bb-cover[hidden] { display: none; }
.bb-cover-title {
  margin: 0; font-size: 16px; font-weight: 600; text-shadow: 0 1px 3px #000;
  background: #0008; padding: 2px 8px; border-radius: 4px;
}
.bb-start {
  width: 72px; height: 72px; border-radius: 50%; border: 0; cursor: pointer;
  background: #000a; color: #fff; font-size: 32px; line-height: 72px;
}
.bb-start:hover, .bb-start:focus-visible { background: #000d; }
.bb-slot-overlay { position: absolute; inset: 0; z-index: 4; pointer-events: none; }
.bb-slot-overlay > * { pointer-events: auto; }
.bb-slot-actions { position: absolute; top: 8px; right: 8px; z-index: 4; display: flex; gap: 8px; }
.bb-bar {
  display: flex; align-items: center; gap: 8px; padding: 4px 0; color: #444; flex-wrap: wrap;
}
.bb-status { margin: 0; flex: 1; min-width: 0; }
.bb-status[data-error] { color: #c62828; }
.bb-bar button { font: inherit; padding: 2px 10px; cursor: pointer; }
`;
