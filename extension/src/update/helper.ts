/** What the popup knows about the local update helper (ADR 003, ADR 007). */
export type HelperStatus =
  | {
      readonly kind: "available";
      readonly version: string;
      readonly installedVersion: string;
      readonly extensionDir: string;
    }
  | { readonly kind: "not-installed" }
  | { readonly kind: "config"; readonly message: string }
  | { readonly kind: "error"; readonly message: string };

/** One update stage reported by the helper. */
export type HelperProgress =
  | { readonly stage: "downloading"; readonly received: number; readonly total: number }
  | { readonly stage: "verifying" }
  | { readonly stage: "installing" };

export type HelperUpdateResult =
  | { readonly ok: true; readonly version: string }
  | { readonly ok: false; readonly code: string; readonly message: string };

export type ProgressListener = (progress: HelperProgress) => void;

/** The local update helper, reached over native messaging. */
export interface HelperClient {
  status(): Promise<HelperStatus>;
  /** Installs `version`; on success the extension reloads itself. */
  requestUpdate(version: string, onProgress: ProgressListener): Promise<HelperUpdateResult>;
}

/** A helper that is never installed: always guided mode. */
export const unavailableHelper: HelperClient = {
  status: () => Promise.resolve({ kind: "not-installed" }),
  requestUpdate: () =>
    Promise.resolve({
      ok: false,
      code: "not_installed",
      message: "The update helper is not installed.",
    }),
};
