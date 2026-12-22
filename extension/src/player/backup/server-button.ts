// "Server: Main / Backup" button in the player bar (roadmap step 23, UC-02).
import type { ServerName } from "./policy";
import type { ServerInfo, ServerSwitch, Unsubscribe } from "../types";
import { serverLabel } from "./messages";

/** What {@link mountServerButton} needs; `Session` fits. */
export interface ServerButtonOptions {
  /** `.bb-bar` of the player. */
  readonly bar: HTMLElement;
  readonly server: () => ServerInfo | null;
  readonly setServer: (server: ServerName) => void;
  readonly subscribe: (listener: (change: ServerSwitch) => void) => Unsubscribe;
}

/**
 * Adds the button before the bar's other buttons; nothing without a backup server.
 * A click picks the other server for this video.
 */
export function mountServerButton(options: ServerButtonOptions): Unsubscribe {
  const first = options.server();
  if (first === null) {
    return () => undefined;
  }
  const doc = options.bar.ownerDocument;
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "bb-server";

  const render = (info: ServerInfo): void => {
    button.textContent = `Server: ${serverLabel(info.active)}`;
    button.dataset["server"] = info.active;
    const other = info.active === "backup" ? "main" : "backup";
    button.title = `${info.host}; click for the ${other} server`;
  };

  const onClick = (): void => {
    const info = options.server();
    if (info !== null) {
      options.setServer(info.active === "backup" ? "main" : "backup");
    }
  };

  render(first);
  options.bar.prepend(button);
  button.addEventListener("click", onClick);
  const unsubscribe = options.subscribe(render);
  return () => {
    unsubscribe();
    button.removeEventListener("click", onClick);
    button.remove();
  };
}
