import type { RecoveryEvent } from "./recovery/types";
import type { EngineError } from "./types";

/** `shaka.util.Error.Category` values we use. */
export const ErrorCategory = {
  NETWORK: 1,
  TEXT: 2,
  MEDIA: 3,
  MANIFEST: 4,
  STREAMING: 5,
  PLAYER: 7,
} as const;

/** `shaka.util.Error.Severity`. */
export const ErrorSeverity = { RECOVERABLE: 1, CRITICAL: 2 } as const;

/** `shaka.util.Error.Code` values we use. */
export const ErrorCode = {
  BAD_HTTP_STATUS: 1001,
  HTTP_ERROR: 1002,
  TIMEOUT: 1003,
  LOAD_INTERRUPTED: 7000,
  OPERATION_ABORTED: 7001,
  OBJECT_DESTROYED: 7003,
} as const;

/** `shaka.net.NetworkingEngine.RequestType`. */
export const RequestType = { MANIFEST: 0, SEGMENT: 1 } as const;

/** True for anything shaped like a Shaka error. */
export function isEngineError(value: unknown): value is EngineError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    typeof record["category"] === "number" &&
    typeof record["code"] === "number" &&
    typeof record["severity"] === "number"
  );
}

/** Wraps any thrown value as an {@link EngineError}; unknown values become category 0. */
export function toEngineError(value: unknown): EngineError {
  if (isEngineError(value)) {
    return { ...value, data: Array.isArray(value.data) ? value.data : [] };
  }
  return {
    category: 0,
    code: 0,
    severity: ErrorSeverity.CRITICAL,
    data: [value instanceof Error ? value.message : String(value)],
  };
}

/** Errors caused by our own load, unload or destroy; never a playback problem. */
export function isInterruption(error: EngineError): boolean {
  return (
    error.category === ErrorCategory.PLAYER &&
    (error.code === ErrorCode.LOAD_INTERRUPTED ||
      error.code === ErrorCode.OPERATION_ABORTED ||
      error.code === ErrorCode.OBJECT_DESTROYED)
  );
}

/** Errors that mean "this stream cannot play here"; the next stream may work. */
export function isUnsupportedSource(error: EngineError): boolean {
  return error.category === ErrorCategory.MANIFEST || error.category === ErrorCategory.MEDIA;
}

/** Short technical name, for example `shaka 1/1001`. */
export function errorDetail(error: EngineError): string {
  return `shaka ${String(error.category)}/${String(error.code)}`;
}

function hostOf(uri: unknown): string | undefined {
  if (typeof uri !== "string") {
    return undefined;
  }
  try {
    return new URL(uri).host;
  } catch {
    return undefined;
  }
}

function numberAt(data: readonly unknown[], index: number): number | undefined {
  const value = data[index];
  return typeof value === "number" ? value : undefined;
}

function networkEvent(error: EngineError): RecoveryEvent {
  const { code, data } = error;
  let requestType: number | undefined;
  let httpStatus: number | undefined;
  if (code === ErrorCode.BAD_HTTP_STATUS) {
    httpStatus = numberAt(data, 1);
    requestType = numberAt(data, 4);
  } else if (code === ErrorCode.HTTP_ERROR) {
    requestType = numberAt(data, 2);
  } else if (code === ErrorCode.TIMEOUT) {
    requestType = numberAt(data, 1);
  }
  let kind: "manifest" | "segment" | "timeout" | "other" = "other";
  if (code === ErrorCode.TIMEOUT) {
    kind = "timeout";
  } else if (requestType === RequestType.MANIFEST) {
    kind = "manifest";
  } else if (requestType === RequestType.SEGMENT) {
    kind = "segment";
  }
  return {
    type: "networkError",
    kind,
    fatal: error.severity === ErrorSeverity.CRITICAL,
    httpStatus,
    host: hostOf(data[0]),
    detail: errorDetail(error),
  };
}

/**
 * Maps a Shaka error to a recovery machine event (ADR 005, ADR 010).
 * Null means "log only": interruptions, text tracks, unknown categories.
 */
export function mapEngineError(error: EngineError, position: number): RecoveryEvent | null {
  const fatal = error.severity === ErrorSeverity.CRITICAL;
  switch (error.category) {
    case ErrorCategory.NETWORK:
      return networkEvent(error);
    case ErrorCategory.MANIFEST:
      return { type: "networkError", kind: "manifest", fatal, detail: errorDetail(error) };
    case ErrorCategory.MEDIA:
    case ErrorCategory.STREAMING:
      return { type: "mediaError", fatal, position, detail: errorDetail(error) };
    default:
      return null;
  }
}
