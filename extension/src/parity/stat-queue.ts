import type { Clock } from "../storage/clock";
import type { ClientInfoItem } from "./types";

/** Boosty batches stats for 1 s after the first queued item. */
export const STAT_BATCH_DELAY_MS = 1000;

export interface StatQueueSinks {
  readonly clock: Clock;
  /** Normal send, with Boosty headers. */
  readonly send: (items: readonly ClientInfoItem[]) => unknown;
  /** Page-hide send via `sendBeacon`. */
  readonly beacon: (items: readonly ClientInfoItem[]) => unknown;
}

/**
 * Mirrors Boosty's stat queue.
 * The first `add` starts a 1 s timer; later adds join the batch.
 * `flush` cancels the timer and sends the batch as a beacon.
 */
export class StatQueue {
  private items: ClientInfoItem[] = [];
  private timer: unknown = undefined;

  constructor(private readonly sinks: StatQueueSinks) {}

  get size(): number {
    return this.items.length;
  }

  add(item: ClientInfoItem): void {
    this.items.push(item);
    if (this.timer === undefined) {
      this.timer = this.sinks.clock.setTimeout(() => {
        this.timer = undefined;
        this.send();
      }, STAT_BATCH_DELAY_MS);
    }
  }

  /** Sends the batch now with a normal request. */
  send(): void {
    this.cancel();
    const batch = this.take();
    if (batch.length > 0) {
      this.sinks.send(batch);
    }
  }

  /** Sends the batch now with a beacon (page hide, unload). */
  flush(): void {
    this.cancel();
    const batch = this.take();
    if (batch.length > 0) {
      this.sinks.beacon(batch);
    }
  }

  private take(): ClientInfoItem[] {
    const batch = this.items;
    this.items = [];
    return batch;
  }

  private cancel(): void {
    if (this.timer !== undefined) {
      this.sinks.clock.clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
