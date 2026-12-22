import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UpdateCheckResult } from "./check";
import { RELEASES_PAGE_URL } from "./github";
import {
  unavailableHelper,
  type HelperClient,
  type HelperProgress,
  type HelperStatus,
  type HelperUpdateResult,
  type ProgressListener,
} from "./helper";
import {
  EXTENSIONS_PAGE_URL,
  HELPER_DOCS_URL,
  mountPopup,
  type PopupDeps,
  progressValue,
} from "./popup";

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
    const pong: HelperStatus = {
      kind: "available",
      version: "0.2.0",
      installedVersion: "1.0.0",
      extensionDir: "C:\\ext",
    };

    function helper(result: HelperUpdateResult) {
      let listener: ProgressListener = () => undefined;
      let finish: (r: HelperUpdateResult) => void = () => undefined;
      const client = {
        status: () => Promise.resolve(pong),
        requestUpdate: vi.fn(
          (_version: string, onProgress: ProgressListener) =>
            new Promise<HelperUpdateResult>((resolve) => {
              listener = onProgress;
              finish = resolve;
            }),
        ),
      } satisfies HelperClient;
      return {
        client,
        progress: (p: HelperProgress) => {
          listener(p);
        },
        finish: () => {
          finish(result);
        },
      };
    }

    it("updates in one click and shows progress", async () => {
      const h = helper({ ok: true, version: "1.1.0" });
      const deps = makeDeps({ helper: h.client });
      await mountPopup(root, deps);
      expect(text("helper-status")).toBe("Update helper: v0.2.0");
      expect(byId("helper-hint")).toBeNull();
      click("update");
      expect(text("phase")).toBe("Updating with the helper…");
      expect(h.client.requestUpdate).toHaveBeenCalledWith("1.1.0", expect.any(Function));
      h.progress({ stage: "downloading", received: 0, total: 0 });
      expect(text("phase")).toBe("Downloading… 0.0 MB");
      h.progress({ stage: "downloading", received: 3145728, total: 0 });
      expect(text("phase")).toBe("Downloading… 3.0 MB");
      expect(byId("phase-progress")?.hasAttribute("data-indeterminate")).toBe(true);
      h.progress({ stage: "downloading", received: 42, total: 100 });
      expect(text("phase")).toBe("Downloading… 42%");
      const bar = byId("phase-progress");
      expect(bar?.getAttribute("role")).toBe("progressbar");
      expect(bar?.getAttribute("aria-valuenow")).toBe("34");
      expect(bar?.querySelector<HTMLElement>(".progress-fill")?.style.width).toBe("34%");
      h.progress({ stage: "downloading", received: 200, total: 100 });
      expect(text("phase")).toBe("Downloading… 100%");
      h.progress({ stage: "verifying" });
      expect(text("phase")).toBe("Verifying checksum…");
      h.progress({ stage: "installing" });
      expect(text("phase")).toBe("Installing…");
      expect((byId("update") as HTMLButtonElement).disabled).toBe(true);
      h.finish();
      await flush();
      expect(text("phase")).toBe("Updated to v1.1.0. Reloading…");
      expect((byId("check-now") as HTMLButtonElement).disabled).toBe(true);
      expect(deps.download).not.toHaveBeenCalled();
    });

    it("shows helper errors with their code", async () => {
      const h = helper({ ok: false, code: "checksum", message: "checksum mismatch" });
      const deps = makeDeps({ helper: h.client });
      await mountPopup(root, deps);
      click("update");
      h.finish();
      await flush();
      expect(text("phase")).toBe("Helper update failed: checksum mismatch [checksum]");
      expect(deps.download).not.toHaveBeenCalled();
    });

    it("shows a config error and falls back to guided mode", async () => {
      const deps = makeDeps({
        helper: {
          ...unavailableHelper,
          status: () => Promise.resolve({ kind: "config", message: "no config file" }),
        },
      });
      await mountPopup(root, deps);
      expect(text("helper-status")).toBe("Update helper: config error: no config file");
      expect(byId("helper-hint")).not.toBeNull();
      click("update");
      await flush();
      expect(deps.download).toHaveBeenCalledWith(available.assetUrl);
    });

    it("shows other helper errors", async () => {
      const deps = makeDeps({
        helper: {
          ...unavailableHelper,
          status: () => Promise.resolve({ kind: "error", message: "Native host has exited." }),
        },
      });
      await mountPopup(root, deps);
      expect(text("helper-status")).toBe("Update helper: Native host has exited.");
    });

    it("shows not installed", async () => {
      await mountPopup(root, makeDeps());
      expect(text("helper-status")).toBe("Update helper: not installed");
    });

    it("falls back to guided mode when the probe throws", async () => {
      const deps = makeDeps({
        helper: { ...unavailableHelper, status: () => Promise.reject(new Error("x")) },
      });
      await mountPopup(root, deps);
      expect(text("helper-status")).toBe("Update helper: x");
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

describe("progressValue", () => {
  it("maps helper stages to a share of the work", () => {
    expect(progressValue(undefined)).toBeUndefined();
    expect(progressValue({ stage: "downloading", received: 5, total: 0 })).toBeUndefined();
    expect(progressValue({ stage: "downloading", received: 50, total: 100 })).toBeCloseTo(0.4);
    expect(progressValue({ stage: "downloading", received: 300, total: 100 })).toBeCloseTo(0.8);
    expect(progressValue({ stage: "verifying" })).toBe(0.85);
    expect(progressValue({ stage: "installing" })).toBe(0.95);
  });
});

describe("popup layout", () => {
  it("marks the status kind, the primary button and the version badge", async () => {
    await mountPopup(root, makeDeps());
    expect(byId("status")?.dataset["kind"]).toBe("available");
    expect(byId("update")?.classList.contains("btn-primary")).toBe(true);
    expect(byId("check-now")?.classList.contains("btn-secondary")).toBe(true);
    expect(byId("installed")?.querySelector(".badge")?.textContent).toBe("v1.0.0");
    expect(byId("helper-status")?.dataset["kind"]).toBe("not-installed");
  });

  it("puts errors in an alert box", async () => {
    await mountPopup(root, makeDeps({ download: vi.fn(() => Promise.reject(new Error("nope"))) }));
    click("update");
    await new Promise((resolve) => setTimeout(resolve, 0));
    const box = byId("phase")?.parentElement;
    expect(box?.getAttribute("role")).toBe("alert");
    expect(box?.dataset["kind"]).toBe("error");
  });
});
