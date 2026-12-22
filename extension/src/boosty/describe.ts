import type { BoostyError } from "./types";

/** One plain line for a Boosty API error. */
export function describeBoostyError(error: BoostyError): string {
  switch (error.kind) {
    case "network":
      return `Network error: ${error.message}`;
    case "aborted":
      return "Request aborted";
    case "http":
      return `HTTP ${String(error.status)} ${error.statusText}`.trim();
    case "invalid-payload":
      return `Unexpected post data: ${error.message}`;
    case "video-not-found":
      return `Video ${error.videoId} not found in the post`;
    case "no-access":
      return "No access to this post";
  }
}
