import type { UpdateCheckResult } from "./check";
import { REPO, RELEASES_PAGE_URL } from "./github";
import type { HelperClient, HelperProgress, HelperStatus } from "./helper";

export const EXTENSIONS_PAGE_URL = "chrome://extensions";
export const HELPER_DOCS_URL = `https://github.com/${REPO}#update-helper`;

export interface PopupDeps {
  readonly currentVersion: string;
  readonly loadCached: () => Promise<UpdateCheckResult | undefined>;
  readonly checkNow: () => Promise<UpdateCheckResult>;
  readonly helper: HelperClient;
  /** Starts a browser download (`chrome.downloads.download`). */
  readonly download: (url: string) => Promise<void>;
  /** Opens a tab (`chrome.tabs.create`); works for `chrome://` pages too. */
  readonly openTab: (url: string) => Promise<void>;
  readonly formatTime?: (ms: number) => string;
}

type Phase =
  | { readonly kind: "idle" }
  | { readonly kind: "checking" }
  | { readonly kind: "downloading" }
  | { readonly kind: "downloaded" }
  | { readonly kind: "updating"; readonly progress?: HelperProgress }
  | { readonly kind: "updated"; readonly version: string }
  | { readonly kind: "failed"; readonly message: string };

interface State {
  result: UpdateCheckResult | undefined;
  phase: Phase;
  helper: HelperStatus;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function helperStatusText(status: HelperStatus): string {
  switch (status.kind) {
    case "available":
      return `Update helper: v${status.version}`;
    case "not-installed":
      return "Update helper: not installed";
    case "config":
      return `Update helper: config error: ${status.message}`;
    case "error":
      return `Update helper: ${status.message}`;
  }
}

function progressText(progress: HelperProgress | undefined): string {
  if (progress === undefined) {
    return "Updating with the helper…";
  }
  switch (progress.stage) {
    case "downloading":
      if (progress.total > 0) {
        const percent = Math.min(100, Math.floor((progress.received / progress.total) * 100));
        return `Downloading… ${String(percent)}%`;
      }
      return `Downloading… ${(progress.received / 1048576).toFixed(1)} MB`;
    case "verifying":
      return "Verifying checksum…";
    case "installing":
      return "Installing…";
  }
}

function defaultFormatTime(ms: number): string {
  return new Date(ms).toLocaleString();
}

/** Renders the update popup into `root` and wires its buttons. */
export async function mountPopup(root: HTMLElement, deps: PopupDeps): Promise<void> {
  const doc = root.ownerDocument;
  const formatTime = deps.formatTime ?? defaultFormatTime;
  const state: State = {
    result: undefined,
    phase: { kind: "idle" },
    helper: { kind: "not-installed" },
  };
  const helperAvailable = (): boolean => state.helper.kind === "available";

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attrs: Record<string, string> = {},
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = doc.createElement(tag);
    for (const [name, value] of Object.entries(attrs)) {
      node.setAttribute(name, value);
    }
    if (text !== undefined) {
      // Plain text only: release notes are never parsed as HTML.
      node.textContent = text;
    }
    return node;
  }

  function button(id: string, label: string, onClick: () => void): HTMLButtonElement {
    const node = el("button", { type: "button", id }, label);
    const kind = state.phase.kind;
    node.disabled = kind === "checking" || kind === "updating" || kind === "updated";
    node.addEventListener("click", onClick);
    return node;
  }

  function statusText(result: UpdateCheckResult | undefined): string {
    if (state.phase.kind === "checking") {
      return "Checking for updates…";
    }
    if (result === undefined) {
      return "Not checked yet.";
    }
    switch (result.status) {
      case "up-to-date":
        return result.latest === undefined ? "Up to date (no releases yet)." : "Up to date.";
      case "available":
        return `Update available: v${result.latest}`;
      case "error":
        return `Check failed: ${result.error.message}`;
    }
  }

  function guidedSteps(): HTMLElement {
    const section = el("section", { id: "guided-steps" });
    section.append(el("p", {}, "The zip is downloading. Then:"));
    const list = el("ol");
    list.append(
      el("li", {}, "Unzip it over the extension folder (replace all files)."),
      el("li", {}, "Open chrome://extensions and press Reload on Boosty Boost."),
    );
    section.append(
      list,
      button("open-extensions", "Open chrome://extensions", () => {
        void deps.openTab(EXTENSIONS_PAGE_URL);
      }),
    );
    return section;
  }

  function helperHint(): HTMLElement {
    const hint = el("p", { id: "helper-hint", class: "hint" });
    hint.append(
      doc.createTextNode("Install the update helper for one-click updates. "),
      button("helper-docs", "How to install", () => {
        void deps.openTab(HELPER_DOCS_URL);
      }),
    );
    return hint;
  }

  function render(): void {
    const { result, phase } = state;
    const nodes: Node[] = [
      el("h1", {}, "Boosty Boost"),
      el("p", { id: "installed" }, `Installed: v${deps.currentVersion}`),
      el("p", { id: "status", class: result?.status ?? "none" }, statusText(result)),
      el("p", { id: "helper-status", class: "hint" }, helperStatusText(state.helper)),
    ];
    if (result !== undefined) {
      nodes.push(
        el("p", { id: "checked-at", class: "hint" }, `Last check: ${formatTime(result.checkedAt)}`),
      );
    }

    if (result?.status === "available") {
      if (result.changelog.trim() !== "") {
        nodes.push(el("pre", { id: "changelog" }, result.changelog));
      }
      const target = result.assetUrl;
      if (target === undefined) {
        nodes.push(
          el("p", { class: "hint" }, "This release has no Chrome zip."),
          button("open-release", "Open release page", () => {
            void deps.openTab(result.releaseUrl);
          }),
        );
      } else {
        nodes.push(
          button("update", `Update to v${result.latest}`, () => {
            void startUpdate(result, target);
          }),
        );
      }
      if (phase.kind === "downloaded" || phase.kind === "downloading") {
        nodes.push(guidedSteps());
      }
      if (!helperAvailable()) {
        nodes.push(helperHint());
      }
    }

    if (phase.kind === "updating") {
      nodes.push(el("p", { id: "phase" }, progressText(phase.progress)));
    }
    if (phase.kind === "updated") {
      nodes.push(el("p", { id: "phase" }, `Updated to v${phase.version}. Reloading…`));
    }
    if (phase.kind === "failed") {
      nodes.push(el("p", { id: "phase", class: "error" }, phase.message));
    }

    nodes.push(
      button("check-now", "Check now", () => {
        void checkNow();
      }),
      button("releases", "All releases", () => {
        void deps.openTab(RELEASES_PAGE_URL);
      }),
    );
    root.replaceChildren(...nodes);
  }

  async function checkNow(): Promise<void> {
    state.phase = { kind: "checking" };
    render();
    try {
      state.result = await deps.checkNow();
      state.phase = { kind: "idle" };
    } catch (error) {
      state.phase = { kind: "failed", message: `Check failed: ${errorMessage(error)}` };
    }
    render();
  }

  async function startUpdate(
    result: Extract<UpdateCheckResult, { status: "available" }>,
    assetUrl: string,
  ): Promise<void> {
    if (helperAvailable()) {
      state.phase = { kind: "updating" };
      render();
      // The background worker reloads the extension after `done`.
      const reply = await deps.helper.requestUpdate(result.latest, (progress) => {
        state.phase = { kind: "updating", progress };
        render();
      });
      state.phase = reply.ok
        ? { kind: "updated", version: reply.version }
        : { kind: "failed", message: `Helper update failed: ${reply.message} [${reply.code}]` };
      render();
      return;
    }

    state.phase = { kind: "downloading" };
    render();
    try {
      await deps.download(assetUrl);
      state.phase = { kind: "downloaded" };
    } catch (error) {
      state.phase = { kind: "failed", message: `Download failed: ${errorMessage(error)}` };
    }
    render();
  }

  const [cached, helper] = await Promise.all([
    deps.loadCached(),
    deps.helper
      .status()
      .catch((error: unknown): HelperStatus => ({ kind: "error", message: errorMessage(error) })),
  ]);
  state.helper = helper;
  // A cache from an older installed version is stale after a manual update.
  state.result = cached?.current === deps.currentVersion ? cached : undefined;
  render();
  if (state.result === undefined) {
    await checkNow();
  }
}
