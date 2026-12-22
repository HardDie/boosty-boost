import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UpdateCheckResult } from "./check";
import { RELEASES_PAGE_URL } from "./github";
import { unavailableHelper, type HelperClient } from "./helper";
import { EXTENSIONS_PAGE_URL, HELPER_DOCS_URL, mountPopup, type PopupDeps } from "./popup";

const available = {
  status: "available" as const,
  current: "1.0.0",
  latest: "1.1.0",
  changelog: "Line one\n<img src=x onerror=alert(1)>",
  releaseUrl: "https://github.com/HardDie/boosty-boost/releases/tag/v1.1.0",
  assetUrl: "https://github.com/dl/boosty-boost-chrome-1.1.0.zip",
  checksumUrl: "https://github.com/dl/SHA256SUMS",
  checkedAt: 0,
} satisfies UpdateCheckResult;
const upToDate: UpdateCheckResult = {
  status: "up-to-date",
  current: "1.0.0",
  latest: "1.0.0",
  checkedAt: 0,
};

let root: HTMLElement;

beforeEach(() => {
  document.body.innerHTML = "";
  root = document.createElement("main");
  document.body.append(root);
});

function makeDeps(overrides: Partial<PopupDeps> = {}) {
  const deps = {
    currentVersion: "1.0.0",
    loadCached: vi.fn(() => Promise.resolve<UpdateCheckResult | undefined>(available)),
    checkNow: vi.fn(() => Promise.resolve(upToDate)),
    helper: unavailableHelper,
    download: vi.fn(() => Promise.resolve()),
    openTab: vi.fn(() => Promise.resolve()),
    reload: vi.fn(),
    ...overrides,
  };
  return deps;
}

const byId = (id: string) => root.querySelector<HTMLElement>(`#${id}`);
const text = (id: string) => byId(id)?.textContent;
const click = (id: string) => {
  const node = byId(id);
  if (node === null) {
    throw new Error(`no #${id}`);
  }
  node.click();
};
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("mountPopup", () => {
  it("shows versions and the changelog as plain text", async () => {
    await mountPopup(root, makeDeps({ formatTime: () => "TIME" }));
    expect(text("installed")).toBe("Installed: v1.0.0");
    expect(text("status")).toBe("Update available: v1.1.0");
    expect(text("checked-at")).toBe("Last check: TIME");
    expect(text("changelog")).toBe(available.changelog);
    expect(root.querySelector("img")).toBeNull();
    expect(text("update")).toBe("Update to v1.1.0");
    expect(byId("helper-hint")).not.toBeNull();
  });

  it("checks automatically when nothing is cached", async () => {
    const deps = makeDeps({ loadCached: () => Promise.resolve(undefined) });
    await mountPopup(root, deps);
    expect(deps.checkNow).toHaveBeenCalledOnce();
    expect(text("status")).toBe("Up to date.");
    expect(byId("update")).toBeNull();
  });

  it("re-checks when the cache is from an older version", async () => {
    const deps = makeDeps({
      loadCached: () => Promise.resolve({ ...upToDate, current: "0.9.0" }),
    });
    await mountPopup(root, deps);
    expect(deps.checkNow).toHaveBeenCalledOnce();
  });

  it("shows checking state, then the result of Check now", async () => {
    let finish: (r: UpdateCheckResult) => void = () => undefined;
    const deps = makeDeps({
      checkNow: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    });
    await mountPopup(root, deps);
    click("check-now");
    expect(text("status")).toBe("Checking for updates…");
    expect((byId("check-now") as HTMLButtonElement).disabled).toBe(true);
    finish({ status: "up-to-date", current: "1.0.0", checkedAt: 0 });
    await flush();
    expect(text("status")).toBe("Up to date (no releases yet).");
  });

  it("shows check errors", async () => {
    const deps = makeDeps({
      loadCached: () =>
        Promise.resolve({
          status: "error",
          current: "1.0.0",
          error: { kind: "network", message: "Network error: offline" },
          checkedAt: 0,
        }),
    });
    await mountPopup(root, deps);
    expect(text("status")).toBe("Check failed: Network error: offline");
  });

  it("shows a thrown check failure", async () => {
    const deps = makeDeps({ checkNow: () => Promise.reject(new Error("boom")) });
    await mountPopup(root, deps);
    click("check-now");
    await flush();
    expect(text("phase")).toBe("Check failed: boom");
  });

  it("guided mode downloads the zip and shows the steps", async () => {
    const deps = makeDeps();
    await mountPopup(root, deps);
    click("update");
    await flush();
    expect(deps.download).toHaveBeenCalledWith(available.assetUrl);
    expect(byId("guided-steps")?.textContent).toContain("Unzip it over the extension folder");
    click("open-extensions");
    expect(deps.openTab).toHaveBeenCalledWith(EXTENSIONS_PAGE_URL);
    click("helper-docs");
    expect(deps.openTab).toHaveBeenCalledWith(HELPER_DOCS_URL);
    click("releases");
    expect(deps.openTab).toHaveBeenCalledWith(RELEASES_PAGE_URL);
  });

  it("shows download errors", async () => {
    const deps = makeDeps({ download: () => Promise.reject(new Error("blocked")) });
    await mountPopup(root, deps);
    click("update");
    await flush();
    expect(text("phase")).toBe("Download failed: blocked");
  });

  it("offers the release page when there is no zip", async () => {
    const noZip: UpdateCheckResult = {
      status: "available",
      current: "1.0.0",
      latest: "1.1.0",
      changelog: " ",
      releaseUrl: "https://github.com/rel",
      checkedAt: 0,
    };
    const deps = makeDeps({ loadCached: () => Promise.resolve(noZip) });
    await mountPopup(root, deps);
    expect(byId("update")).toBeNull();
    expect(byId("changelog")).toBeNull();
    click("open-release");
    expect(deps.openTab).toHaveBeenCalledWith("https://github.com/rel");
  });

  describe("helper mode", () => {
    function helper(result: { ok: true } | { ok: false; message: string }) {
      return {
        isHelperAvailable: () => Promise.resolve(true),
        requestUpdate: vi.fn(() => Promise.resolve(result)),
      } satisfies HelperClient;
    }

    it("updates in one click and reloads", async () => {
      const h = helper({ ok: true });
      const deps = makeDeps({ helper: h });
      await mountPopup(root, deps);
      expect(byId("helper-hint")).toBeNull();
      click("update");
      expect(text("phase")).toBe("Updating with the helper…");
      await flush();
      expect(h.requestUpdate).toHaveBeenCalledWith({
        version: "1.1.0",
        assetUrl: "https://github.com/dl/boosty-boost-chrome-1.1.0.zip",
        checksumUrl: "https://github.com/dl/SHA256SUMS",
      });
      expect(deps.reload).toHaveBeenCalledOnce();
      expect(deps.download).not.toHaveBeenCalled();
    });

    it("shows helper errors", async () => {
      const h = helper({ ok: false, message: "checksum mismatch" });
      const withoutChecksum: UpdateCheckResult = {
        status: "available",
        current: "1.0.0",
        latest: "1.1.0",
        changelog: "",
        releaseUrl: available.releaseUrl,
        assetUrl: available.assetUrl,
        checkedAt: 0,
      };
      const deps = makeDeps({ helper: h, loadCached: () => Promise.resolve(withoutChecksum) });
      await mountPopup(root, deps);
      click("update");
      await flush();
      expect(h.requestUpdate).toHaveBeenCalledWith(
        expect.not.objectContaining({ checksumUrl: expect.anything() as unknown }),
      );
      expect(text("phase")).toBe("Helper update failed: checksum mismatch");
      expect(deps.reload).not.toHaveBeenCalled();
    });

    it("falls back to guided mode when the probe throws", async () => {
      const deps = makeDeps({
        helper: { ...unavailableHelper, isHelperAvailable: () => Promise.reject(new Error("x")) },
      });
      await mountPopup(root, deps);
      expect(byId("helper-hint")).not.toBeNull();
    });
  });

  it("uses the default time format", async () => {
    await mountPopup(root, makeDeps());
    expect(text("checked-at")).toContain("Last check:");
  });

  it("stringifies non-Error failures", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const deps = makeDeps({ download: () => Promise.reject("nope") });
    await mountPopup(root, deps);
    click("update");
    await flush();
    expect(text("phase")).toBe("Download failed: nope");
  });
});
