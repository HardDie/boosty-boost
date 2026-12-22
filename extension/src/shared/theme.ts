/**
 * Design tokens of every extension surface (ADR 011).
 * They follow Boosty's look: its font stack, rounded corners, orange accent.
 * Light and dark sets; the page theme picks one (`bindTheme`).
 */

export type ThemeName = "light" | "dark";

/** Set on our shadow hosts; `:host([data-bb-theme="dark"])` picks the dark set. */
export const THEME_ATTRIBUTE = "data-bb-theme";

/** Boosty's theme classes on `<body>`. */
export const DARK_CLASS = "dark-theme";
export const LIGHT_CLASSES: readonly string[] = ["light-theme", "light-x-theme"];

/** Boosty's orange; marks, seek bar, switches, focus rings. */
export const ACCENT = "#f15f2c";

type Tokens = Readonly<Record<string, string>>;

/** Shared by both themes. */
const COMMON: Tokens = {
  // Inter comes from the page's own @font-face; we never fetch fonts.
  font: 'Inter, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  accent: ACCENT,
  "accent-hover": "#db440f",
  // Fills under white text; Boosty's orange is only 3.3:1 with white.
  "accent-strong": "#c8430f",
  "accent-strong-hover": "#b23a0b",
  "on-accent": "#fff",
  "radius-sm": "4px",
  "radius-md": "8px",
  "radius-lg": "16px",
  "radius-pill": "999px",
  "space-1": "4px",
  "space-2": "8px",
  "space-3": "12px",
  "space-4": "16px",
  "space-5": "24px",
  focus: `0 0 0 2px ${ACCENT}`,
  duration: "150ms",
};

const LIGHT: Tokens = {
  text: "#242b2c",
  muted: "#6b6b6b",
  bg: "#f6f6f6",
  surface: "#fff",
  "surface-raised": "#fff",
  "surface-hover": "rgba(0, 0, 0, 0.05)",
  chip: "rgba(0, 0, 0, 0.07)",
  border: "#eaeaea",
  "border-strong": "#d6d6d6",
  "accent-text": "#c8430f",
  "accent-soft": "rgba(241, 95, 44, 0.1)",
  danger: "#bd2e3e",
  "danger-soft": "rgba(189, 46, 62, 0.1)",
  warning: "#9a5b00",
  "warning-soft": "rgba(240, 180, 41, 0.16)",
  success: "#1a7530",
  "success-soft": "rgba(26, 117, 48, 0.1)",
  shadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
};

const DARK: Tokens = {
  text: "#eee",
  muted: "#9a9a9a",
  bg: "#191919",
  surface: "#262626",
  "surface-raised": "#2e2e2e",
  "surface-hover": "rgba(255, 255, 255, 0.07)",
  chip: "rgba(255, 255, 255, 0.07)",
  border: "#3c3c3c",
  "border-strong": "#4a4a4a",
  "accent-text": "#ef7729",
  "accent-soft": "rgba(241, 95, 44, 0.16)",
  danger: "#ff7a6e",
  "danger-soft": "rgba(255, 122, 110, 0.14)",
  warning: "#f0b429",
  "warning-soft": "rgba(240, 180, 41, 0.14)",
  success: "#5fd07a",
  "success-soft": "rgba(95, 208, 122, 0.14)",
  shadow: "0 4px 16px rgba(0, 0, 0, 0.5)",
};

/** Over the video: always dark, whatever the page theme. */
const VIDEO: Tokens = {
  ...DARK,
  text: "#fff",
  muted: "#b3b3b3",
  surface: "rgba(28, 28, 28, 0.92)",
  "surface-raised": "#2a2a2a",
  "surface-hover": "rgba(255, 255, 255, 0.12)",
  border: "rgba(255, 255, 255, 0.16)",
  "accent-text": "#ff8a65",
  danger: "#ff7a6e",
  warning: "#ffcc4d",
};

function declarations(tokens: Tokens): string {
  return Object.entries(tokens)
    .map(([name, value]) => `--bb-${name}: ${value};`)
    .join(" ");
}

const REDUCED_MOTION = "--bb-duration: 0ms;";

/**
 * Token CSS for a shadow root (`:host`) or a page (`:root`, the popup).
 * 1. `:host`: dark when the host has `data-bb-theme="dark"`.
 * 2. `:root`: dark when the system prefers it.
 * 3. Reduced motion sets `--bb-duration` to 0.
 */
export function themeCss(scope: ":host" | ":root"): string {
  const base = `${scope} { ${declarations(COMMON)} ${declarations(LIGHT)} color-scheme: light; }`;
  const darkBody = `${declarations(DARK)} color-scheme: dark;`;
  const dark =
    scope === ":host"
      ? `:host([${THEME_ATTRIBUTE}="dark"]) { ${darkBody} }`
      : `@media (prefers-color-scheme: dark) { :root { ${darkBody} } }`;
  const motion = `@media (prefers-reduced-motion: reduce) { ${scope} { ${REDUCED_MOTION} } }`;
  return `${base}\n${dark}\n${motion}\n`;
}

/** Puts the always-dark video tokens on `selector` (the video box). */
export function videoTokensCss(selector: string): string {
  return `${selector} { ${declarations(VIDEO)} color-scheme: dark; }\n`;
}

interface MediaQueryLike {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

function darkQuery(doc: Document): MediaQueryLike | undefined {
  const view = doc.defaultView;
  if (view === null || !("matchMedia" in view)) {
    return undefined;
  }
  return view.matchMedia("(prefers-color-scheme: dark)");
}

/**
 * Boosty's theme: `dark-theme` or `light-theme` on `<body>`.
 * Without either class, the system preference decides.
 */
export function pageTheme(doc: Document): ThemeName {
  // `body` is null before the parser reaches it.
  const classes = (doc.body as HTMLElement | null)?.classList;
  if (classes?.contains(DARK_CLASS) === true) {
    return "dark";
  }
  if (LIGHT_CLASSES.some((name) => classes?.contains(name) === true)) {
    return "light";
  }
  return darkQuery(doc)?.matches === true ? "dark" : "light";
}

/**
 * Keeps `data-bb-theme` on `host` in step with the page theme.
 * Watches `<body>` classes and the system preference.
 * Returns a function that stops watching.
 */
export function bindTheme(
  host: HTMLElement,
  Observer: typeof MutationObserver | undefined = host.ownerDocument.defaultView?.MutationObserver,
): () => void {
  const doc = host.ownerDocument;
  const apply = (): void => {
    const theme = pageTheme(doc);
    if (host.getAttribute(THEME_ATTRIBUTE) !== theme) {
      host.setAttribute(THEME_ATTRIBUTE, theme);
    }
  };
  apply();
  const query = darkQuery(doc);
  query?.addEventListener("change", apply);
  const observer = Observer === undefined ? undefined : new Observer(apply);
  const body = doc.body as HTMLElement | null;
  if (body !== null) {
    observer?.observe(body, { attributes: true, attributeFilter: ["class"] });
  }
  return () => {
    observer?.disconnect();
    query?.removeEventListener("change", apply);
  };
}
