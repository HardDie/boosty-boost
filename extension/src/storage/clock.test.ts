import { afterEach, describe, expect, it, vi } from "vitest";

import { systemClock } from "./clock";
import { FakeClock } from "./test-clock";

describe("systemClock", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the real time", () => {
    vi.useFakeTimers({ now: 1234 });
    expect(systemClock.now()).toBe(1234);
  });

  it("schedules and cancels timers", () => {
    vi.useFakeTimers();
    const fired = vi.fn();
    const cancelled = vi.fn();
    systemClock.setTimeout(fired, 100);
    const handle = systemClock.setTimeout(cancelled, 100);
    systemClock.clearTimeout(handle);
    vi.advanceTimersByTime(100);
    expect(fired).toHaveBeenCalledOnce();
    expect(cancelled).not.toHaveBeenCalled();
  });
});

describe("FakeClock", () => {
  it("fires timers in time order and only when due", () => {
    const clock = new FakeClock(0);
    const order: string[] = [];
    clock.setTimeout(() => order.push("b"), 20);
    clock.setTimeout(() => order.push("a"), 10);
    clock.setTimeout(() => order.push("c"), 50);
    clock.advance(30);
    expect(order).toEqual(["a", "b"]);
    expect(clock.now()).toBe(30);
    expect(clock.pendingTimers).toBe(1);
  });

  it("runs timers scheduled by timers and honours clearTimeout", () => {
    const clock = new FakeClock();
    const seen: number[] = [];
    const dropped = clock.setTimeout(() => seen.push(-1), 5);
    clock.clearTimeout(dropped);
    clock.setTimeout(() => {
      seen.push(clock.now());
      clock.setTimeout(() => seen.push(clock.now()), 5);
    }, 5);
    const start = clock.now();
    clock.advance(10);
    expect(seen).toEqual([start + 5, start + 10]);
  });
});
