import { describe, expect, it } from "vitest";

import { FakeClock } from "../storage/test-clock";
import { STAT_BATCH_DELAY_MS, StatQueue } from "./stat-queue";
import { TEST_VIDEO, testViewer } from "./testing";
import type { ClientInfoItem } from "./types";
import { clientInfoItem } from "./video-stats";

function setup() {
  const clock = new FakeClock();
  const sent: ClientInfoItem[][] = [];
  const beacons: ClientInfoItem[][] = [];
  const queue = new StatQueue({
    clock,
    send: (items) => sent.push([...items]),
    beacon: (items) => beacons.push([...items]),
  });
  return { clock, sent, beacons, queue };
}

const a = clientInfoItem("VIDEO_RESUMED", { data2: "0" }, TEST_VIDEO, testViewer());
const b = clientInfoItem("VIDEO_STARTED", { data2: "2869" }, TEST_VIDEO, testViewer());

describe("StatQueue", () => {
  it("batches items for 1 s after the first one", () => {
    const { clock, sent, queue } = setup();
    queue.add(a);
    clock.advance(STAT_BATCH_DELAY_MS - 1);
    queue.add(b);
    expect(sent).toHaveLength(0);
    expect(queue.size).toBe(2);
    clock.advance(1);
    expect(sent).toEqual([[a, b]]);
    expect(queue.size).toBe(0);
    expect(clock.pendingTimers).toBe(0);
  });

  it("does not extend the window on later adds", () => {
    const { clock, sent, queue } = setup();
    queue.add(a);
    clock.advance(500);
    queue.add(b);
    clock.advance(500);
    expect(sent).toHaveLength(1);
  });

  it("flushes as a beacon and cancels the timer", () => {
    const { clock, sent, beacons, queue } = setup();
    queue.add(a);
    queue.flush();
    expect(beacons).toEqual([[a]]);
    clock.advance(STAT_BATCH_DELAY_MS);
    expect(sent).toHaveLength(0);
  });

  it("does nothing when empty", () => {
    const { sent, beacons, queue } = setup();
    queue.flush();
    queue.send();
    expect(sent).toHaveLength(0);
    expect(beacons).toHaveLength(0);
  });

  it("sends now on demand", () => {
    const { clock, sent, queue } = setup();
    queue.add(a);
    queue.send();
    expect(sent).toEqual([[a]]);
    expect(clock.pendingTimers).toBe(0);
  });
});
