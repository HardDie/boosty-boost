import { describe, expect, it, vi } from "vitest";

import { windowNetwork } from "./network";

describe("windowNetwork", () => {
  it("reads onLine and follows online and offline events", () => {
    const network = windowNetwork(window);
    expect(network.isOnline()).toBe(navigator.onLine);
    const listener = vi.fn();
    const off = network.subscribe(listener);
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    off();
    window.dispatchEvent(new Event("offline"));
    expect(listener.mock.calls).toEqual([[false], [true]]);
  });
});
