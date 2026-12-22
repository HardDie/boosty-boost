/** Styles of the error overlay, toasts and diagnostics panel. */
export const OVERLAY_CSS = `
.bb-error {
  position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: 8px; padding: 16px;
  box-sizing: border-box; background: #000c; color: #fff; text-align: center;
}
.bb-error[hidden], .bb-diag[hidden], .bb-diag-text[hidden] { display: none; }
.bb-error-title { margin: 0; font-size: 16px; font-weight: 600; }
.bb-error[data-fatal] .bb-error-title { color: #ff8a80; }
.bb-error-summary { margin: 0; font-size: 15px; max-width: 40em; }
.bb-error-details {
  margin: 0; padding: 0; list-style: none; color: #ccc;
  font: 12px/1.5 ui-monospace, monospace;
}
.bb-error-buttons { display: flex; gap: 8px; margin-top: 4px; }
.bb-ui-button {
  font: 13px/1.4 system-ui, sans-serif; padding: 4px 14px; border-radius: 4px;
  border: 1px solid #fff6; background: #222; color: #fff; cursor: pointer;
}
.bb-ui-button:hover, .bb-ui-button:focus-visible {
  background: #444; outline: 2px solid #4da3ff; outline-offset: 1px;
}
.bb-retry { background: #1565c0; border-color: #1565c0; }
.bb-toasts {
  position: absolute; top: 12px; left: 50%; transform: translateX(-50%); z-index: 3;
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  max-width: 90%; pointer-events: none;
}
.bb-toast {
  margin: 0; padding: 6px 12px; border-radius: 4px; background: #000d; color: #fff;
  font-size: 13px; text-align: center;
}
.bb-toast[data-level="error"] { color: #ff8a80; }
.bb-diag-toggle {
  position: absolute; top: 8px; left: 8px; z-index: 3; width: 28px; height: 28px;
  display: flex; align-items: center; justify-content: center;
  padding: 0; border-radius: 50%; font-weight: 700; opacity: 0.6;
}
.bb-diag-toggle svg { width: 16px; height: 16px; fill: currentColor; }
.bb-diag-toggle:hover, .bb-diag-toggle:focus-visible,
.bb-diag-toggle[aria-expanded="true"] { opacity: 1; }
.bb-diag {
  position: absolute; top: 44px; left: 8px; bottom: 56px; z-index: 4;
  width: min(560px, calc(100% - 16px)); box-sizing: border-box;
  display: flex; flex-direction: column; gap: 6px; padding: 8px;
  background: #111e; color: #fff; border: 1px solid #fff3; border-radius: 6px;
}
.bb-diag-head { display: flex; align-items: center; gap: 8px; }
.bb-diag-title { margin: 0; flex: 1; font-weight: 600; }
.bb-diag-note { margin: 0; font-size: 12px; color: #ccc; }
.bb-diag-note:empty { display: none; }
.bb-diag-text { flex: 0 0 auto; height: 6em; font: 11px/1.4 ui-monospace, monospace; }
.bb-diag-log {
  flex: 1; min-height: 0; margin: 0; padding: 0; list-style: none; overflow: auto;
  font: 11px/1.5 ui-monospace, monospace; white-space: pre-wrap; word-break: break-all;
}
.bb-diag-log [data-level="warn"] { color: #ffd54f; }
.bb-diag-log [data-level="error"] { color: #ff8a80; }
`;
