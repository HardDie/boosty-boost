// The few `chrome.*` APIs the e2e suite calls inside the service worker
// (`worker.evaluate`). Extension code uses WXT's `browser` instead.
declare namespace chrome.downloads {
  interface DownloadOptions {
    url: string;
    filename?: string;
    saveAs?: boolean;
  }
  interface DownloadItem {
    id: number;
    url: string;
    filename: string;
    state: "in_progress" | "interrupted" | "complete";
  }
  function download(options: DownloadOptions): Promise<number>;
  function search(query: object): Promise<DownloadItem[]>;
  function cancel(id: number): Promise<void>;
}

declare namespace chrome.storage.local {
  function get(key: string): Promise<Record<string, unknown>>;
  function set(items: Record<string, unknown>): Promise<void>;
}
