import type { NetworkSignals } from "./types";

/** `navigator.onLine` plus the `online` and `offline` events of `win`. */
export function windowNetwork(
  win: Pick<Window, "addEventListener" | "removeEventListener"> & {
    readonly navigator: Pick<Navigator, "onLine">;
  },
): NetworkSignals {
  return {
    isOnline: () => win.navigator.onLine,
    subscribe: (listener) => {
      const online = (): void => {
        listener(true);
      };
      const offline = (): void => {
        listener(false);
      };
      win.addEventListener("online", online);
      win.addEventListener("offline", offline);
      return () => {
        win.removeEventListener("online", online);
        win.removeEventListener("offline", offline);
      };
    },
  };
}
