import type { UpdateCheckResult } from "./check";

export interface Badge {
  readonly text: string;
  readonly color: string;
}

export const BADGE_COLOR = "#d93025";

/** "NEW" when an update is available; empty otherwise. */
export function badgeFor(result: UpdateCheckResult | undefined): Badge {
  return result?.status === "available"
    ? { text: "NEW", color: BADGE_COLOR }
    : { text: "", color: BADGE_COLOR };
}
