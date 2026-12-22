/** A list that keeps only the newest `capacity` items. */
export interface RingBuffer<T> {
  push(item: T): void;
  /** Items, oldest first. */
  items(): T[];
  readonly size: number;
  readonly capacity: number;
}

/** Creates a {@link RingBuffer}; `capacity` is at least 1. */
export function createRingBuffer<T>(capacity: number): RingBuffer<T> {
  const limit = Math.max(1, Math.floor(capacity));
  const slots: T[] = [];
  let next = 0;
  return {
    push(item) {
      if (slots.length < limit) {
        slots.push(item);
        return;
      }
      slots[next] = item;
      next = (next + 1) % limit;
    },
    items() {
      return [...slots.slice(next), ...slots.slice(0, next)];
    },
    get size() {
      return slots.length;
    },
    capacity: limit,
  };
}
