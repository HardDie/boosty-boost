/** What the extension asks the helper to install. */
export interface HelperUpdateRequest {
  readonly version: string;
  readonly assetUrl: string;
  readonly checksumUrl?: string;
}

export type HelperUpdateResult =
  { readonly ok: true } | { readonly ok: false; readonly message: string };

/**
 * The local update helper (ADR 003).
 * Roadmap step 15 implements it over native messaging.
 */
export interface HelperClient {
  isHelperAvailable(): Promise<boolean>;
  requestUpdate(request: HelperUpdateRequest): Promise<HelperUpdateResult>;
}

/** Used until the native messaging client exists: always guided mode. */
export const unavailableHelper: HelperClient = {
  isHelperAvailable: () => Promise.resolve(false),
  requestUpdate: () =>
    Promise.resolve({ ok: false, message: "The update helper is not installed." }),
};
