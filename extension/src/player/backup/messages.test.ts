import { describe, expect, it } from "vitest";

import type { ServerSwitch } from "../types";
import { serverLabel, switchMessage } from "./messages";

const BASE = { mainHost: "vd1.okcdn.ru", backupHost: "vd9.okcdn.ru", manual: false } as const;

function change(reason: ServerSwitch["reason"], active: ServerSwitch["active"]): ServerSwitch {
  return { ...BASE, reason, active, host: active === "backup" ? BASE.backupHost : BASE.mainHost };
}

describe("switchMessage", () => {
  it("words every reason with the host", () => {
    expect(switchMessage(change("network", "backup"))).toBe(
      "Switched to backup server vd9.okcdn.ru",
    );
    expect(switchMessage(change("slow", "backup"))).toBe(
      "Slow download, switched to backup server vd9.okcdn.ru",
    );
    expect(switchMessage(change("slowRevert", "main"))).toBe(
      "Backup server is slow too, back to main server vd1.okcdn.ru",
    );
    expect(switchMessage(change("refresh", "main"))).toBe(
      "Fresh links, back to main server vd1.okcdn.ru",
    );
    expect(switchMessage(change("manual", "backup"))).toBe("Using backup server vd9.okcdn.ru");
    expect(switchMessage(change("manual", "main"))).toBe("Using main server vd1.okcdn.ru");
  });

  it("labels the server", () => {
    expect(serverLabel("main")).toBe("Main");
    expect(serverLabel("backup")).toBe("Backup");
  });
});
