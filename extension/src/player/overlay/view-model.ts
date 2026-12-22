/**
 * Pure view logic of the error overlay and toasts (roadmap step 9, UC-04).
 */
import { formatDetails, summarize } from "../recovery/messages";
import type { ShowErrorAction } from "../types";

/** Where an error shows. */
export type ErrorView = "overlay" | "toast";

/**
 * Overlay when playback waits: the player gave up or a retry timer runs.
 * Toast otherwise; playback goes on or resumes by itself.
 */
export function viewFor(action: ShowErrorAction): ErrorView {
  return action.fatal || action.details.retryInMs !== undefined ? "overlay" : "toast";
}

/** Milliseconds left of the retry timer; undefined when none runs. */
export function remainingMs(
  action: ShowErrorAction,
  shownAt: number,
  now: number,
): number | undefined {
  const wait = action.details.retryInMs;
  if (wait === undefined) {
    return undefined;
  }
  return Math.max(0, shownAt + wait - now);
}

/** The summary with a live countdown: "retrying in 3 s", then "retrying now". */
export function liveSummary(action: ShowErrorAction, shownAt: number, now: number): string {
  const left = remainingMs(action, shownAt, now);
  if (left === undefined) {
    return action.summary;
  }
  const details = { ...action.details, retryInMs: left > 0 ? left : undefined };
  return summarize({ kind: action.kind, fatal: action.fatal, nextStep: action.nextStep, details });
}

/** What the overlay renders. */
export interface OverlayModel {
  readonly title: string;
  readonly summary: string;
  /** Kind, HTTP status, host, segment, position, next step. */
  readonly details: readonly string[];
  readonly fatal: boolean;
  /** Ms to the next visible countdown change; undefined when it is final. */
  readonly nextTickMs: number | undefined;
}

/** Builds the overlay model at time `now`. */
export function overlayModel(action: ShowErrorAction, shownAt: number, now: number): OverlayModel {
  const left = remainingMs(action, shownAt, now);
  return {
    title: action.fatal ? "Playback stopped" : "Playback interrupted",
    summary: liveSummary(action, shownAt, now),
    details: formatDetails(action),
    fatal: action.fatal,
    // The countdown shows whole seconds, rounded up.
    nextTickMs: left === undefined || left === 0 ? undefined : left % 1000 || 1000,
  };
}
