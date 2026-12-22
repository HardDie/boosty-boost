/**
 * Human-readable texts of the recovery machine (ideas 3.5), in English.
 * Pure functions; the machine and the overlay both use them.
 */
import type {
  ErrorDetails,
  ErrorReport,
  NextStep,
  Phase,
  RecoveryEvent,
  SegmentRef,
} from "./types";

/** Formats seconds as `m:ss` or `h:mm:ss`. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  if (h > 0) {
    return `${String(h)}:${String(m).padStart(2, "0")}:${ss}`;
  }
  return `${String(m)}:${ss}`;
}

/** Formats a delay as whole seconds, rounded up: `4 s`. */
export function formatDelay(ms: number): string {
  return `${String(Math.max(0, Math.ceil(ms / 1000)))} s`;
}

function attemptOf(details: ErrorDetails): string {
  if (details.attempt === undefined || details.maxAttempts === undefined) {
    return "";
  }
  return ` (attempt ${String(details.attempt)} of ${String(details.maxAttempts)})`;
}

function retryIn(details: ErrorDetails): string {
  const wait = details.retryInMs === undefined ? "now" : `in ${formatDelay(details.retryInMs)}`;
  return `retrying ${wait}${attemptOf(details)}`;
}

function giveUp(report: ErrorReport, what: string): string {
  const tries =
    report.details.attempt === undefined ? "" : ` after ${String(report.details.attempt)} attempts`;
  return `${what}${tries}. Press Retry to try again.`;
}

function mediaSummary(report: ErrorReport): string {
  const at = formatTime(report.details.position);
  switch (report.nextStep) {
    case "skipSegment": {
      const to = formatTime(report.details.skipTo ?? report.details.position);
      return `Skipped a broken part of the video: ${at} to ${to}`;
    }
    case "reloadSource":
      return `Video decode error at ${at} again, reloading the stream`;
    case "giveUp":
      return giveUp(report, `The video keeps failing to decode at ${at}`);
    case "retry":
    case "refreshLinks":
    case "recoverMedia":
    case "waitForNetwork":
      return `Video decode error at ${at}, recovering`;
  }
}

function networkSummary(report: ErrorReport, label: string): string {
  if (report.nextStep === "giveUp") {
    return giveUp(report, `${label}: could not load the video`);
  }
  if (report.nextStep === "refreshLinks") {
    const wait =
      report.details.retryInMs === undefined ? "" : ` in ${formatDelay(report.details.retryInMs)}`;
    return `${label}, getting fresh video links${wait}${attemptOf(report.details)}`;
  }
  return `${label}, ${retryIn(report.details)}`;
}

/** One-line summary for the toast or overlay. */
export function summarize(report: ErrorReport): string {
  switch (report.kind) {
    case "network":
      return networkSummary(report, "Network lost");
    case "manifest":
      return networkSummary(report, "Could not load the video playlist");
    case "expiredLink":
      return networkSummary(report, "Video link expired");
    case "stall":
      if (report.nextStep === "giveUp") {
        return giveUp(report, `Playback is stuck at ${formatTime(report.details.position)}`);
      }
      return `Playback stalled at ${formatTime(report.details.position)}, reloading the stream${attemptOf(report.details)}`;
    case "offline":
      return "You are offline. Playback resumes when the network is back.";
    case "media":
      return mediaSummary(report);
  }
}

const NEXT_STEP_TEXT: Record<NextStep, string> = {
  retry: "retry",
  refreshLinks: "refresh links",
  reloadSource: "reload the stream",
  recoverMedia: "recover the decoder",
  skipSegment: "skip the broken segment",
  waitForNetwork: "wait for the network",
  giveUp: "give up",
};

/** Text of a next step, for the details list. */
export function describeNextStep(step: NextStep): string {
  return NEXT_STEP_TEXT[step];
}

/** `video #3 at 0:20 (4 s)`; type and number only when known. */
function describeSegment(segment: SegmentRef): string {
  const index = segment.index === undefined ? undefined : `#${String(segment.index)}`;
  const name = [segment.contentType, index].filter((part) => part !== undefined).join(" ");
  const at = `at ${formatTime(segment.start)} (${String(segment.duration)} s)`;
  return name === "" ? at : `${name} ${at}`;
}

/** Technical detail lines for the overlay and "Copy details". */
export function formatDetails(report: ErrorReport): string[] {
  const d = report.details;
  const lines = [`Kind: ${report.kind}`, `Position: ${formatTime(d.position)}`];
  if (d.httpStatus !== undefined) {
    lines.push(`HTTP status: ${String(d.httpStatus)}`);
  }
  if (d.host !== undefined) {
    lines.push(`Host: ${d.host}`);
  }
  if (d.segment !== undefined) {
    lines.push(`Segment: ${describeSegment(d.segment)}`);
  }
  if (d.detail !== undefined) {
    lines.push(`Detail: ${d.detail}`);
  }
  if (d.attempt !== undefined && d.maxAttempts !== undefined) {
    lines.push(`Attempt: ${String(d.attempt)} of ${String(d.maxAttempts)}`);
  }
  lines.push(`Next step: ${describeNextStep(report.nextStep)}`);
  return lines;
}

function describeEvent(event: RecoveryEvent): string {
  switch (event.type) {
    case "networkError": {
      const status = event.httpStatus === undefined ? "" : ` HTTP ${String(event.httpStatus)}`;
      const fatal = event.fatal ? "fatal" : "non-fatal";
      return `${fatal} network error (${event.kind})${status}`;
    }
    case "mediaError": {
      const segment =
        event.segment === undefined ? "" : `, segment ${describeSegment(event.segment)}`;
      return `${event.fatal ? "fatal" : "non-fatal"} media error at ${formatTime(event.position)}${segment}`;
    }
    case "retryTimerFired":
      return `retry timer ${String(event.timerId)} fired`;
    case "linksRefreshFailed":
      return `link refresh failed${event.reason === undefined ? "" : `: ${event.reason}`}`;
    case "progress":
      return `progress ${formatTime(event.currentTime)}`;
    case "seek":
      return `seek to ${formatTime(event.position)}`;
    case "loaded":
    case "playing":
    case "play":
    case "pause":
    case "stallTick":
    case "offline":
    case "online":
    case "linksRefreshed":
    case "userRetry":
      return event.type;
  }
}

/** Diagnostics log line for one handled event. */
export function formatLogLine(event: RecoveryEvent, from: Phase, to: Phase): string {
  const change = from === to ? from : `${from} -> ${to}`;
  return `${describeEvent(event)} [${change}]`;
}
