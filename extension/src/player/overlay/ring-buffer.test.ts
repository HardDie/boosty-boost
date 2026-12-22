import { describe, expect, it } from "vitest";

import { createRingBuffer } from "./ring-buffer";

describe("createRingBuffer", () => {
  it("keeps items in order until full", () => {
    const ring = createRingBuffer<number>(3);
    ring.push(1);
    ring.push(2);
    expect(ring.items()).toEqual([1, 2]);
    expect(ring.size).toBe(2);
    expect(ring.capacity).toBe(3);
  });

  it("drops the oldest items when full", () => {
    const ring = createRingBuffer<number>(3);
    for (let i = 1; i <= 7; i++) {
      ring.push(i);
    }
    expect(ring.items()).toEqual([5, 6, 7]);
    expect(ring.size).toBe(3);
  });

  it("holds at least one item", () => {
    const ring = createRingBuffer<string>(0);
    ring.push("a");
    ring.push("b");
    expect(ring.items()).toEqual(["b"]);
  });
});
