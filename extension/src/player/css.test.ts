import { describe, expect, it } from "vitest";

import { adaptShakaCss, PLAYER_CSS } from "./css";

describe("adaptShakaCss", () => {
  it("moves root variables to the host and drops font faces", () => {
    const css =
      ":root{--a:1}.x{color:red}@font-face{font-family:Roboto;src:url(https://fonts.gstatic.com/x.ttf)}:root .y{}";
    const out = adaptShakaCss(css);
    expect(out).toBe(":host{--a:1}.x{color:red}:host .y{}");
    expect(out).not.toContain("gstatic");
  });

  it("ships our own styles", () => {
    expect(PLAYER_CSS).toContain(".bb-player");
    expect(PLAYER_CSS).toContain("--bb-accent");
    expect(PLAYER_CSS).toContain("--shaka-font-family: var(--bb-font)");
  });
});
