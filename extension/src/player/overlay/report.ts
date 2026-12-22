/**
 * Plain-text diagnostics for "Copy details" (UC-04).
 * Never holds cookies or tokens; URLs are masked by {@link maskText}.
 */
import { formatDetails, formatTime } from "../recovery/messages";
import type { PlayerLogEntry, PlayerState, ShowErrorAction } from "../types";
import { maskText } from "./mask";

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

/** Local wall time `HH:MM:SS.mmm` for the panel. */
export function formatClock(at: number): string {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
}

/** One log line as shown and copied. */
export function formatEntry(entry: PlayerLogEntry): string {
  return `${formatClock(entry.at)} ${entry.level.toUpperCase().padEnd(5)} ${maskText(entry.message)}`;
}

/** Everything the report needs. */
export interface ReportInput {
  readonly version: string;
  readonly videoId: string;
  /** Page address without the query, for example the post URL. */
  readonly page?: string | undefined;
  readonly userAgent?: string | undefined;
  readonly now: number;
  readonly state: PlayerState;
  readonly lastError?: ShowErrorAction | undefined;
  readonly log: readonly PlayerLogEntry[];
}

function describeState(state: PlayerState): string {
  const parts = [
    `phase ${state.phase}`,
    `stream ${state.stream ?? "none"}`,
    `position ${formatTime(state.position)}`,
  ];
  if (!state.started) {
    parts.push("not started");
  }
  if (state.buffering) {
    parts.push("buffering");
  }
  return parts.join(", ");
}

/** Builds the report; every line goes through {@link maskText}. */
export function buildReport(input: ReportInput): string {
  const lines = [
    "Boosty Boost diagnostics",
    `Extension: ${input.version}`,
    `Time: ${new Date(input.now).toISOString()}`,
    `Video: ${input.videoId}`,
  ];
  if (input.page !== undefined) {
    lines.push(`Page: ${input.page}`);
  }
  if (input.userAgent !== undefined) {
    lines.push(`Browser: ${input.userAgent}`);
  }
  lines.push(`State: ${describeState(input.state)}`);
  if (input.lastError !== undefined) {
    lines.push("", `Last error: ${input.lastError.summary}`);
    lines.push(...formatDetails(input.lastError).map((line) => `  ${line}`));
  }
  lines.push("", `Recent events (${String(input.log.length)}):`);
  lines.push(...input.log.map(formatEntry));
  return maskText(lines.join("\n"));
}
