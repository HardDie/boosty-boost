import { describe, expect, it } from "vitest";

import {
  AUTO_COOLDOWN_MS,
  type BackupEvent,
  type BackupState,
  createBackupState,
  isSlowSample,
  nextBackup,
  SLOW_SHARE,
  SLOW_WINDOW_MS,
  type Switch,
} from "./policy";

const SLOW: BackupEvent = { type: "sample", slow: true };
const OK: BackupEvent = { type: "sample", slow: false };

/** Runs `event` once a second from `from` for `seconds`; returns the last time and switches. */
function feed(
  state: BackupState,
  event: BackupEvent,
  from: number,
  seconds: number,
): { state: BackupState; now: number; switches: Switch[] } {
  let current = state;
  const switches: Switch[] = [];
  let now = from;
  for (let i = 0; i < seconds; i++) {
    now = from + i * 1000;
    const result = nextBackup(current, event, now);
    current = result.state;
    if (result.switchTo !== undefined) {
      switches.push(result.switchTo);
    }
  }
  return { state: current, now, switches };
}

describe("createBackupState", () => {
  it("starts on the main server in auto mode", () => {
    const state = createBackupState();
    expect(state.active).toBe("main");
    expect(state.manual).toBe(false);
  });
});

describe("nextBackup: recovery ladder", () => {
  it("switches to backup when a retry after the link refresh is scheduled", () => {
    const state = createBackupState();
    const early = nextBackup(state, { type: "retry", afterRefresh: false }, 0);
    expect(early.switchTo).toBeUndefined();
    const late = nextBackup(early.state, { type: "retry", afterRefresh: true }, 0);
    expect(late.switchTo).toEqual({ server: "backup", reason: "network" });
    expect(late.state.active).toBe("backup");
    // Further failures stay on backup: no flapping.
    const again = nextBackup(late.state, { type: "retry", afterRefresh: true }, 1);
    expect(again.switchTo).toBeUndefined();
  });

  it("returns to main on the next successful link refresh", () => {
    const backup = nextBackup(createBackupState(), { type: "retry", afterRefresh: true }, 0).state;
    const back = nextBackup(backup, { type: "linksRefreshed" }, 5);
    expect(back.switchTo).toEqual({ server: "main", reason: "refresh" });
    expect(back.state.active).toBe("main");
    expect(nextBackup(back.state, { type: "linksRefreshed" }, 6).switchTo).toBeUndefined();
  });

  it("never switches by itself after a manual choice", () => {
    const manual = nextBackup(createBackupState(), { type: "manual", server: "main" }, 0);
    expect(manual.switchTo).toBeUndefined();
    expect(manual.state.manual).toBe(true);
    expect(
      nextBackup(manual.state, { type: "retry", afterRefresh: true }, 1).switchTo,
    ).toBeUndefined();
    expect(feed(manual.state, SLOW, 0, 60).switches).toEqual([]);
  });

  it("keeps a manual backup through a link refresh", () => {
    const manual = nextBackup(createBackupState(), { type: "manual", server: "backup" }, 0);
    expect(manual.switchTo).toEqual({ server: "backup", reason: "manual" });
    expect(nextBackup(manual.state, { type: "linksRefreshed" }, 1).switchTo).toBeUndefined();
    const main = nextBackup(manual.state, { type: "manual", server: "main" }, 2);
    expect(main.switchTo).toEqual({ server: "main", reason: "manual" });
  });
});

describe("nextBackup: slow download", () => {
  it("switches after a window of mostly slow samples", () => {
    const run = feed(createBackupState(), SLOW, 0, SLOW_WINDOW_MS / 1000 + 1);
    expect(run.switches).toEqual([{ server: "backup", reason: "slow" }]);
    expect(run.state.active).toBe("backup");
  });

  it("switches when ticks run a little late", () => {
    let state = createBackupState();
    const switches: Switch[] = [];
    for (let i = 0; i <= 25; i++) {
      const result = nextBackup(state, SLOW, i * 1001);
      state = result.state;
      if (result.switchTo !== undefined) {
        switches.push(result.switchTo);
      }
    }
    expect(switches).toEqual([{ server: "backup", reason: "slow" }]);
  });

  it("does not switch before the window is full", () => {
    const run = feed(createBackupState(), SLOW, 0, SLOW_WINDOW_MS / 1000 - 1);
    expect(run.switches).toEqual([]);
  });

  it("tolerates a few good samples inside the window", () => {
    let state = createBackupState();
    const switches: Switch[] = [];
    for (let i = 0; i <= 25; i++) {
      // One good sample in ten keeps the slow share above the bar.
      const result = nextBackup(state, i % 10 === 5 ? OK : SLOW, i * 1000);
      state = result.state;
      if (result.switchTo !== undefined) {
        switches.push(result.switchTo);
      }
    }
    expect(SLOW_SHARE).toBeLessThanOrEqual(0.9);
    expect(switches).toEqual([{ server: "backup", reason: "slow" }]);
  });

  it("does not switch on mostly good samples", () => {
    let state = createBackupState();
    for (let i = 0; i <= 60; i++) {
      const result = nextBackup(state, i % 2 === 0 ? OK : SLOW, i * 1000);
      state = result.state;
      expect(result.switchTo).toBeUndefined();
    }
  });

  it("an idle sample clears the window", () => {
    const slow = feed(createBackupState(), SLOW, 0, 15).state;
    const idle = nextBackup(slow, { type: "idle" }, 15_000).state;
    expect(feed(idle, SLOW, 16_000, 15).switches).toEqual([]);
  });

  it("keeps a backup that is not slow", () => {
    const switched = feed(createBackupState(), SLOW, 0, 21);
    const good = feed(switched.state, OK, switched.now + 1000, 60);
    expect(good.switches).toEqual([]);
    expect(good.state.active).toBe("backup");
    expect(good.state.trial).toBe(false);
  });

  it("goes back once when the backup is slow too, then stops", () => {
    const switched = feed(createBackupState(), SLOW, 0, 21);
    const slowBackup = feed(switched.state, SLOW, switched.now + 1000, 21);
    expect(slowBackup.switches).toEqual([{ server: "main", reason: "slowRevert" }]);
    expect(slowBackup.state.autoOff).toBe(true);
    const later = feed(slowBackup.state, SLOW, slowBackup.now + AUTO_COOLDOWN_MS, 60);
    expect(later.switches).toEqual([]);
  });

  it("tries again only after the cooldown", () => {
    const switched = feed(createBackupState(), SLOW, 0, 21);
    const accepted = feed(switched.state, OK, switched.now + 1000, 25);
    const main = nextBackup(accepted.state, { type: "linksRefreshed" }, accepted.now + 1000);
    expect(main.switchTo).toEqual({ server: "main", reason: "refresh" });
    const soon = feed(main.state, SLOW, accepted.now + 2000, 60);
    expect(soon.switches).toEqual([]);
    const late = feed(main.state, SLOW, switched.now + AUTO_COOLDOWN_MS, 21);
    expect(late.switches).toEqual([{ server: "backup", reason: "slow" }]);
  });

  it("a network switch to backup does not start a trial", () => {
    const backup = nextBackup(createBackupState(), { type: "retry", afterRefresh: true }, 0).state;
    expect(backup.trial).toBe(false);
    expect(feed(backup, SLOW, 1000, 60).switches).toEqual([]);
  });
});

describe("isSlowSample", () => {
  it("is slow when red without a comfortable buffer, or waiting for data", () => {
    expect(isSlowSample({ level: "red", bufferedAhead: 3, waiting: false })).toBe(true);
    expect(isSlowSample({ level: "red", bufferedAhead: 40, waiting: false })).toBe(false);
    expect(isSlowSample({ level: "green", bufferedAhead: 0, waiting: true })).toBe(true);
    expect(isSlowSample({ level: "yellow", bufferedAhead: 2, waiting: false })).toBe(false);
  });
});
