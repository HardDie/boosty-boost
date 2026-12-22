import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ACCENT,
  bindTheme,
  DARK_CLASS,
  pageTheme,
  THEME_ATTRIBUTE,
  themeCss,
  videoTokensCss,
} from "./theme";

type Listener = () => void;

/** A `matchMedia` stand-in that tests can flip. */
function stubMatchMedia(matches: boolean): { set: (next: boolean) => void; listeners: Listener[] } {
  const listeners: Listener[] = [];
  const query = {
    matches,
    addEventListener: (_type: string, listener: Listener) => listeners.push(listener),
    removeEventListener: (_type: string, listener: Listener) => {
      listeners.splice(listeners.indexOf(listener), 1);
    },
  };
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => query),
  );
  return {
    listeners,
    set: (next) => {
      query.matches = next;
      for (const listener of [...listeners]) {
        listener();
      }
    },
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.className = "";
  document.body.innerHTML = "";
});

describe("themeCss", () => {
  it("puts the light set on the host and the dark set behind the attribute", () => {
    const css = themeCss(":host");
    expect(css).toContain(":host {");
    expect(css).toContain(`--bb-accent: ${ACCENT};`);
    expect(css).toContain("--bb-text: #242b2c;");
    expect(css).toContain(`:host([${THEME_ATTRIBUTE}="dark"]) {`);
    expect(css).toContain("--bb-text: #eee;");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("--bb-duration: 0ms;");
  });

  it("follows the system preference on a page", () => {
    const css = themeCss(":root");
    expect(css).toContain(":root {");
    expect(css).toContain("@media (prefers-color-scheme: dark) { :root {");
    expect(css).not.toContain(THEME_ATTRIBUTE);
  });

  it("scopes the always-dark video tokens", () => {
    const css = videoTokensCss(".bb-player");
    expect(css.startsWith(".bb-player {")).toBe(true);
    expect(css).toContain("--bb-text: #fff;");
    expect(css).toContain("color-scheme: dark;");
  });
});

describe("pageTheme", () => {
  it("reads Boosty's body classes first", () => {
    stubMatchMedia(false);
    document.body.className = `desktop ${DARK_CLASS}`;
    expect(pageTheme(document)).toBe("dark");
    stubMatchMedia(true);
    document.body.className = "desktop light-theme";
    expect(pageTheme(document)).toBe("light");
    document.body.className = "light-x-theme";
    expect(pageTheme(document)).toBe("light");
  });

  it("falls back to the system preference", () => {
    stubMatchMedia(true);
    expect(pageTheme(document)).toBe("dark");
    stubMatchMedia(false);
    expect(pageTheme(document)).toBe("light");
  });

  it("is light in a document without a window", () => {
    const doc = document.implementation.createHTMLDocument("x");
    expect(doc.defaultView).toBeNull();
    expect(pageTheme(doc)).toBe("light");
  });

  it("is light before the body exists", () => {
    const doc = document.implementation.createHTMLDocument("x");
    doc.documentElement.replaceChildren();
    expect(pageTheme(doc)).toBe("light");
  });
});

describe("bindTheme", () => {
  it("tracks body classes and the system preference until unbound", async () => {
    const media = stubMatchMedia(false);
    const host = document.createElement("div");
    document.body.append(host);
    const unbind = bindTheme(host);
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("light");

    document.body.classList.add(DARK_CLASS);
    await flush();
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("dark");

    document.body.classList.remove(DARK_CLASS);
    await flush();
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    media.set(true);
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("dark");

    unbind();
    expect(media.listeners).toEqual([]);
    document.body.classList.add("light-theme");
    await flush();
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("dark");
  });

  it("works without a MutationObserver or a body", () => {
    const doc = document.implementation.createHTMLDocument("x");
    doc.documentElement.replaceChildren();
    const host = doc.createElement("div");
    const unbind = bindTheme(host, undefined);
    expect(host.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    unbind();
  });
});
