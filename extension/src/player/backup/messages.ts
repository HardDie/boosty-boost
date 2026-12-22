import type { ServerSwitch } from "../types";

/** Toast and log text of a server switch (roadmap step 23). */
export function switchMessage(change: ServerSwitch): string {
  switch (change.reason) {
    case "network":
      return `Switched to backup server ${change.host}`;
    case "slow":
      return `Slow download, switched to backup server ${change.host}`;
    case "slowRevert":
      return `Backup server is slow too, back to main server ${change.host}`;
    case "refresh":
      return `Fresh links, back to main server ${change.host}`;
    case "manual":
      return change.active === "backup"
        ? `Using backup server ${change.host}`
        : `Using main server ${change.host}`;
  }
}

/** Short label of the active server. */
export function serverLabel(active: ServerSwitch["active"]): string {
  return active === "backup" ? "Backup" : "Main";
}
