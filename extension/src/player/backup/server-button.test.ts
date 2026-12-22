import { describe, expect, it, vi } from "vitest";

import type { ServerInfo, ServerSwitch } from "../types";
import type { ServerName } from "./policy";
import { mountServerButton } from "./server-button";

const MAIN: ServerInfo = {
  active: "main",
  host: "vd1.okcdn.ru",
  mainHost: "vd1.okcdn.ru",
  backupHost: "vd9.okcdn.ru",
  manual: false,
};

function setup(initial: ServerInfo | null) {
  const bar = document.createElement("div");
  bar.append(document.createElement("button"));
  let info = initial;
  let listener: ((change: ServerSwitch) => void) | undefined;
  const unsubscribe = vi.fn();
  const setServer = vi.fn<(server: ServerName) => void>((server) => {
    if (info === null) {
      return;
    }
    info = { ...info, active: server, host: server === "backup" ? info.backupHost : info.mainHost };
    listener?.({ ...info, reason: "manual" });
  });
  const stop = mountServerButton({
    bar,
    server: () => info,
    setServer,
    subscribe: (next) => {
      listener = next;
      return unsubscribe;
    },
  });
  return { bar, stop, setServer, unsubscribe, clear: () => (info = null) };
}

describe("mountServerButton", () => {
  it("adds nothing without a backup server", () => {
    const t = setup(null);
    expect(t.bar.querySelector(".bb-server")).toBeNull();
    t.stop();
    expect(t.unsubscribe).not.toHaveBeenCalled();
  });

  it("shows the server and toggles it on click", () => {
    const t = setup(MAIN);
    const button = t.bar.querySelector<HTMLButtonElement>(".bb-server");
    expect(t.bar.firstElementChild).toBe(button);
    expect(button?.textContent).toBe("Server: Main");
    expect(button?.title).toBe("vd1.okcdn.ru; click for the backup server");
    button?.click();
    expect(t.setServer).toHaveBeenLastCalledWith("backup");
    expect(button?.textContent).toBe("Server: Backup");
    expect(button?.dataset["server"]).toBe("backup");
    button?.click();
    expect(t.setServer).toHaveBeenLastCalledWith("main");
    expect(button?.textContent).toBe("Server: Main");
  });

  it("ignores a click once the server is gone and cleans up", () => {
    const t = setup(MAIN);
    const button = t.bar.querySelector<HTMLButtonElement>(".bb-server");
    t.clear();
    button?.click();
    expect(t.setServer).not.toHaveBeenCalled();
    t.stop();
    expect(t.unsubscribe).toHaveBeenCalledOnce();
    expect(t.bar.querySelector(".bb-server")).toBeNull();
  });
});
