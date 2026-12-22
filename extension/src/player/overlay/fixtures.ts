/** Test helpers for the overlay; not shipped code paths. */
import { summarize } from "../recovery/messages";
import type { ErrorDetails, ErrorReport } from "../recovery/types";
import type { ShowErrorAction } from "../types";

/** A `showError` action with a real summary. */
export function showError(
  report: Partial<Omit<ErrorReport, "details">> & { details?: Partial<ErrorDetails> } = {},
): ShowErrorAction {
  const full: ErrorReport = {
    kind: report.kind ?? "network",
    fatal: report.fatal ?? false,
    nextStep: report.nextStep ?? "retry",
    details: { position: 83, ...report.details },
  };
  return { type: "showError", summary: summarize(full), ...full };
}
