import { afterEach, describe, expect, it, vi } from "vitest";

import { THEME_ATTRIBUTE } from "../shared/theme";
import { mountReturnButton, RETURN_ATTRIBUTE, RETURN_TEXT } from "./return-button";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("mountReturnButton", () => {
  it("adds a button in its own shadow host right after the original", () => {
    const original = document.createElement("div");
    document.body.append(original);
    const onClick = vi.fn();
    const remove = mountReturnButton(original, onClick);
    const host = original.nextElementSibling;
    expect(host?.hasAttribute(RETURN_ATTRIBUTE)).toBe(true);
    expect(host?.getAttribute(THEME_ATTRIBUTE)).toBe("light");
    expect(host?.shadowRoot?.querySelector("style")?.textContent).toContain("--bb-accent");
    expect(original.childElementCount).toBe(0);
    const button = host?.shadowRoot?.querySelector("button");
    expect(button?.textContent).toBe(RETURN_TEXT);
    expect(button?.type).toBe("button");
    button?.click();
    expect(onClick).toHaveBeenCalledOnce();
    remove();
    expect(document.querySelector(`[${RETURN_ATTRIBUTE}]`)).toBeNull();
  });
});
