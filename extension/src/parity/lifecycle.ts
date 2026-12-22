/** Anything with a `flush` that sends queued stats as a beacon. */
export interface Flushable {
  flush(): void;
}

/**
 * Flushes on `visibilitychange` to hidden and on `pagehide`, like Boosty.
 * Returns a function that removes the listeners.
 */
export function bindPageLifecycle(
  target: Flushable,
  doc: Pick<Document, "addEventListener" | "removeEventListener" | "visibilityState">,
  win: Pick<Window, "addEventListener" | "removeEventListener">,
): () => void {
  const onVisibility = (): void => {
    if (doc.visibilityState === "hidden") {
      target.flush();
    }
  };
  const onPageHide = (): void => {
    target.flush();
  };
  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", onPageHide);
  return () => {
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", onPageHide);
  };
}
