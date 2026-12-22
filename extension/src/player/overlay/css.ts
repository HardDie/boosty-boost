/**
 * Styles of the error overlay, toasts and diagnostics panel.
 * They sit over the video and use the always-dark video tokens (ADR 011).
 */
export const OVERLAY_CSS = `
.bb-error {
  position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column;
  align-items: center; justify-content: center; gap: var(--bb-space-2); padding: var(--bb-space-4);
  box-sizing: border-box; background: rgba(12, 12, 12, 0.82); color: var(--bb-text); text-align: center;
  backdrop-filter: blur(3px); animation: bb-fade var(--bb-duration) ease-out;
}
.bb-error[hidden], .bb-diag[hidden], .bb-diag-text[hidden] { display: none; }
.bb-error-title { margin: 0; font-size: 18px; font-weight: 600; }
.bb-error[data-fatal] .bb-error-title { color: var(--bb-danger); }
.bb-error-summary { margin: 0; font-size: 15px; max-width: 40em; }
.bb-error-details {
  margin: var(--bb-space-1) 0 0; padding: var(--bb-space-2) var(--bb-space-3); list-style: none;
  color: var(--bb-muted); background: rgba(255, 255, 255, 0.06); border-radius: var(--bb-radius-md);
  font: 12px/1.5 var(--bb-mono); text-align: left; max-width: 90%; overflow: hidden;
}
.bb-error-details:empty { display: none; }
.bb-error-buttons { display: flex; gap: var(--bb-space-2); margin-top: var(--bb-space-2); }
.bb-ui-button {
  font: 600 13px/1.4 var(--bb-font); padding: 7px 16px; border-radius: var(--bb-radius-md);
  border: 1px solid var(--bb-border); background: rgba(255, 255, 255, 0.08); color: var(--bb-text);
  cursor: pointer; transition: background-color var(--bb-duration), border-color var(--bb-duration);
}
.bb-ui-button:hover { background: var(--bb-surface-hover); border-color: rgba(255, 255, 255, 0.32); }
.bb-ui-button:focus-visible { outline: none; box-shadow: var(--bb-focus); }
.bb-retry { background: var(--bb-accent-strong); border-color: var(--bb-accent-strong); color: var(--bb-on-accent); }
.bb-retry:hover { background: var(--bb-accent-strong-hover); border-color: var(--bb-accent-strong-hover); }
.bb-toasts {
  position: absolute; top: var(--bb-space-3); left: 50%; transform: translateX(-50%); z-index: 3;
  display: flex; flex-direction: column; align-items: center; gap: 6px;
  max-width: 80%; pointer-events: none;
}
.bb-toast {
  margin: 0; padding: 8px 14px; border-radius: var(--bb-radius-md); background: var(--bb-surface);
  color: var(--bb-text); font-size: 13px; text-align: center; box-shadow: var(--bb-shadow);
  border-left: 3px solid var(--bb-accent); animation: bb-toast-in var(--bb-duration) ease-out;
}
.bb-toast[data-level="error"] { color: var(--bb-danger); border-left-color: var(--bb-danger); }
.bb-diag-toggle {
  position: absolute; top: var(--bb-space-2); left: var(--bb-space-2); z-index: 3;
  width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;
  padding: 0; border-radius: 50%; border-color: transparent; background: rgba(0, 0, 0, 0.45);
  opacity: 0.7;
}
.bb-diag-toggle svg { width: 16px; height: 16px; fill: currentColor; }
.bb-diag-toggle:hover, .bb-diag-toggle:focus-visible,
.bb-diag-toggle[aria-expanded="true"] { opacity: 1; background: rgba(0, 0, 0, 0.7); }
.bb-diag-toggle[aria-expanded="true"] { color: var(--bb-accent-text); }
.bb-diag {
  position: absolute; top: 48px; left: var(--bb-space-2); bottom: 56px; z-index: 4;
  width: min(560px, calc(100% - 16px)); box-sizing: border-box;
  display: flex; flex-direction: column; gap: var(--bb-space-2); padding: var(--bb-space-3);
  background: var(--bb-surface); color: var(--bb-text); border: 1px solid var(--bb-border);
  border-radius: var(--bb-radius-md); box-shadow: var(--bb-shadow);
  animation: bb-fade var(--bb-duration) ease-out;
}
.bb-diag-head { display: flex; align-items: center; gap: var(--bb-space-2); }
.bb-diag-title { margin: 0; flex: 1; font-weight: 600; font-size: 15px; }
.bb-diag-head .bb-ui-button { padding: 4px 12px; font-size: 12px; }
.bb-diag-head .bb-diag-close { width: 28px; padding: 0; font-size: 18px; line-height: 1; }
.bb-diag-note { margin: 0; font-size: 12px; color: var(--bb-muted); }
.bb-diag-note:empty { display: none; }
.bb-diag-text {
  flex: 0 0 auto; height: 6em; font: 11px/1.4 var(--bb-mono); color: var(--bb-text);
  background: rgba(0, 0, 0, 0.35); border: 1px solid var(--bb-border); border-radius: var(--bb-radius-sm);
}
.bb-diag-log {
  flex: 1; min-height: 0; margin: 0; padding: var(--bb-space-2); list-style: none; overflow: auto;
  font: 11px/1.5 var(--bb-mono); white-space: pre-wrap; word-break: break-all; color: var(--bb-muted);
  background: rgba(0, 0, 0, 0.35); border-radius: var(--bb-radius-sm);
  scrollbar-width: thin; scrollbar-color: rgba(255, 255, 255, 0.3) transparent;
}
.bb-diag-log [data-level="warn"] { color: var(--bb-warning); }
.bb-diag-log [data-level="error"] { color: var(--bb-danger); }
@keyframes bb-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes bb-toast-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .bb-error, .bb-toast, .bb-diag { animation: none; }
}
`;
