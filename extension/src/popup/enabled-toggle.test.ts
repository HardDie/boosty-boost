import { beforeEach, describe, expect, it, vi } from "vitest";

import { ENABLED_LABEL, type EnabledToggleDeps, mountEnabledToggle } from "./enabled-toggle";

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("header");
  document.body.append(root);
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const byId = (id: string) => root.querySelector<HTMLElement>(`#${id}`);

function makeDeps(overrides: Partial<EnabledToggleDeps> = {}) {
  return {
    load: vi.fn(() => Promise.resolve(true)),
    save: vi.fn<(enabled: boolean) => Promise<void>>(() => Promise.resolve()),
    shortcut: vi.fn(() => Promise.resolve<string | undefined>("Alt+Shift+B")),
    ...overrides,
  };
}

describe("mountEnabledToggle", () => {
  it("renders an accessible switch with the stored state", async () => {
    const input = await mountEnabledToggle(root, makeDeps({ load: () => Promise.resolve(false) }));
    expect(input.type).toBe("checkbox");
    expect(input.getAttribute("role")).toBe("switch");
    expect(input.checked).toBe(false);
    expect(input.disabled).toBe(false);
    expect(root.querySelector(`label[for="${input.id}"]`)?.textContent.trim()).toBe(ENABLED_LABEL);
    expect(input.getAttribute("aria-describedby")).toBe("enabled-hint");
    expect(byId("enabled-hint")?.textContent).toContain("shortcut Alt+Shift+B");
    expect(byId("enabled-error")?.hidden).toBe(true);
  });

  it("is disabled until the state is loaded", async () => {
    let resolve: (value: boolean) => void = () => undefined;
    const pending = mountEnabledToggle(
      root,
      makeDeps({ load: () => new Promise<boolean>((r) => (resolve = r)) }),
    );
    expect(byId("enabled-toggle")).toHaveProperty("disabled", true);
    resolve(true);
    expect((await pending).disabled).toBe(false);
  });

  it("saves the new state on click and blocks clicks while saving", async () => {
    let finish: () => void = () => undefined;
    const deps = makeDeps({ save: vi.fn(() => new Promise<void>((r) => (finish = r))) });
    const input = await mountEnabledToggle(root, deps);
    input.click();
    expect(deps.save).toHaveBeenCalledWith(false);
    expect(input.disabled).toBe(true);
    finish();
    await flush();
    expect(input.disabled).toBe(false);
    expect(input.checked).toBe(false);
  });

  it("reverts and shows the error when saving fails", async () => {
    const deps = makeDeps({ save: () => Promise.reject(new Error("quota")) });
    const input = await mountEnabledToggle(root, deps);
    input.click();
    await flush();
    expect(input.checked).toBe(true);
    expect(input.disabled).toBe(false);
    expect(byId("enabled-error")?.hidden).toBe(false);
    expect(byId("enabled-error")?.textContent).toBe("Could not save: quota");
  });

  it("formats non-Error failures", async () => {
    const second = await mountEnabledToggle(
      root,
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      makeDeps({ save: () => Promise.reject("plain") }),
    );
    second.click();
    await flush();
    expect(byId("enabled-error")?.textContent).toBe("Could not save: plain");
  });

  it.each([
    ["unset", () => Promise.resolve(""), "set a shortcut at chrome://extensions/shortcuts"],
    ["failing", () => Promise.reject(new Error("no")), "set a shortcut"],
  ])("points to the shortcuts page when the shortcut is %s", async (_name, shortcut, text) => {
    await mountEnabledToggle(root, makeDeps({ shortcut }));
    expect(byId("enabled-hint")?.textContent).toContain(text);
  });

  it("works without a shortcut lookup", async () => {
    await mountEnabledToggle(root, {
      load: () => Promise.resolve(true),
      save: () => Promise.resolve(),
    });
    expect(byId("enabled-hint")?.textContent).toContain("chrome://extensions/shortcuts");
  });
});
