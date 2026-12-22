// Native messaging client for the update helper (ADR 007, protocol 1).
import * as v from "valibot";

import type {
  HelperClient,
  HelperProgress,
  HelperStatus,
  HelperUpdateResult,
  ProgressListener,
} from "./helper";

/** Native messaging host name; the installers register it (ADR 007). */
export const HOST_NAME = "com.harddie.boosty_boost";
export const PROTOCOL = 1;
/** Chrome's `lastError` when the host is not registered. */
export const HOST_NOT_FOUND = "Specified native messaging host not found.";
export const PING_TIMEOUT_MS = 5000;

/** A `chrome.runtime.Port` from `connectNative`, behind a small adapter. */
export interface NativePort {
  postMessage(message: object): void;
  onMessage(listener: (message: unknown) => void): void;
  /** `error` is `chrome.runtime.lastError.message`, if any. */
  onDisconnect(listener: (error: string | undefined) => void): void;
  disconnect(): void;
}

export type ConnectNative = (host: string) => NativePort;

const base = { protocol: v.literal(PROTOCOL), id: v.optional(v.string()) };

const MessageSchema = v.variant("type", [
  v.object({
    ...base,
    type: v.literal("pong"),
    version: v.string(),
    extensionDir: v.string(),
    installedVersion: v.string(),
  }),
  v.object({
    ...base,
    type: v.literal("progress"),
    stage: v.picklist(["downloading", "verifying", "installing"]),
    received: v.optional(v.number(), 0),
    total: v.optional(v.number(), 0),
  }),
  v.object({ ...base, type: v.literal("done"), version: v.string() }),
  v.object({ ...base, type: v.literal("error"), code: v.string(), message: v.string() }),
]);

type Message = v.InferOutput<typeof MessageSchema>;

/** How a session ends when the helper does not answer as expected. */
interface Failure {
  readonly code: string;
  readonly message: string;
}

type Step<T> = { readonly done: true; readonly value: T } | { readonly done: false };

const pending = { done: false } as const;

export interface NativeHelperOptions {
  readonly connect: ConnectNative;
  readonly pingTimeoutMs?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toProgress(message: Extract<Message, { type: "progress" }>): HelperProgress {
  if (message.stage === "downloading") {
    return { stage: "downloading", received: message.received, total: message.total };
  }
  return { stage: message.stage };
}

/** Creates a helper client over `chrome.runtime.connectNative`. */
export function createNativeHelper(options: NativeHelperOptions): HelperClient {
  let nextId = 0;

  /**
   * Opens one port, sends `request`, and feeds each reply to `handle`
   * until it returns a value. Every path disconnects the port.
   */
  function session<T>(
    request: Record<string, unknown>,
    handle: (message: Message) => Step<T>,
    onFailure: (failure: Failure) => T,
    timeoutMs?: number,
  ): Promise<T> {
    nextId += 1;
    const id = String(nextId);
    return new Promise<T>((resolve) => {
      let settled = false;
      let port: NativePort | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const finish = (value: T): void => {
        if (settled) {
          return;
        }
        settled = true;
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        port?.disconnect();
        resolve(value);
      };

      try {
        port = options.connect(HOST_NAME);
        port.onMessage((raw) => {
          const parsed = v.safeParse(MessageSchema, raw);
          if (!parsed.success) {
            finish(
              onFailure({ code: "bad_message", message: "Unexpected message from the helper." }),
            );
            return;
          }
          const message = parsed.output;
          if (message.id !== undefined && message.id !== id) {
            return;
          }
          const step = handle(message);
          if (step.done) {
            finish(step.value);
          }
        });
        port.onDisconnect((error) => {
          if (error === HOST_NOT_FOUND) {
            finish(
              onFailure({ code: "not_installed", message: "The update helper is not installed." }),
            );
            return;
          }
          finish(
            onFailure({
              code: "disconnected",
              message: error ?? "The helper closed the connection.",
            }),
          );
        });
        if (timeoutMs !== undefined) {
          timer = setTimeout(() => {
            finish(
              onFailure({
                code: "timeout",
                message: `The helper did not answer in ${String(timeoutMs / 1000)} s.`,
              }),
            );
          }, timeoutMs);
        }
        port.postMessage({ protocol: PROTOCOL, id, ...request });
      } catch (error) {
        finish(onFailure({ code: "connect", message: errorMessage(error) }));
      }
    });
  }

  return {
    status: () =>
      session<HelperStatus>(
        { type: "ping" },
        (message) => {
          switch (message.type) {
            case "pong":
              return {
                done: true,
                value: {
                  kind: "available",
                  version: message.version,
                  installedVersion: message.installedVersion,
                  extensionDir: message.extensionDir,
                },
              };
            case "error":
              return {
                done: true,
                value:
                  message.code === "config"
                    ? { kind: "config", message: message.message }
                    : { kind: "error", message: message.message },
              };
            case "progress":
            case "done":
              return pending;
          }
        },
        (failure) =>
          failure.code === "not_installed"
            ? { kind: "not-installed" }
            : { kind: "error", message: failure.message },
        options.pingTimeoutMs ?? PING_TIMEOUT_MS,
      ),

    requestUpdate: (version: string, onProgress: ProgressListener) =>
      session<HelperUpdateResult>(
        { type: "update", version },
        (message) => {
          switch (message.type) {
            case "progress":
              onProgress(toProgress(message));
              return pending;
            case "done":
              return { done: true, value: { ok: true, version: message.version } };
            case "error":
              return {
                done: true,
                value: { ok: false, code: message.code, message: message.message },
              };
            case "pong":
              return pending;
          }
        },
        (failure) => ({ ok: false, ...failure }),
      ),
  };
}
