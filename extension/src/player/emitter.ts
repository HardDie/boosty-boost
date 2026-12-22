import type { Unsubscribe } from "./types";

/** A tiny typed event emitter; a throwing listener never breaks the others. */
export interface Emitter<E> {
  on<K extends keyof E>(type: K, listener: (payload: E[K]) => void): Unsubscribe;
  emit<K extends keyof E>(type: K, payload: E[K]): void;
  clear(): void;
}

export function createEmitter<E>(onListenerError?: (error: unknown) => void): Emitter<E> {
  const listeners = new Map<keyof E, Set<(payload: never) => void>>();
  return {
    on(type, listener) {
      let set = listeners.get(type);
      if (set === undefined) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    emit(type, payload) {
      const set = listeners.get(type);
      if (set === undefined) {
        return;
      }
      for (const listener of [...set] as ((value: E[typeof type]) => void)[]) {
        try {
          listener(payload);
        } catch (error) {
          onListenerError?.(error);
        }
      }
    },
    clear() {
      listeners.clear();
    },
  };
}
