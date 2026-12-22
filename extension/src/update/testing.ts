// Test fixtures shared by the update tests.
import type { FetchFn } from "./github";
import type { KeyValueArea } from "./store";

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });
}

export function fetchReturning(response: Response): FetchFn {
  return () => Promise.resolve(response);
}

export function releaseJson(tag: string, extra: Record<string, unknown> = {}): unknown {
  const version = tag.replace(/^v/, "");
  const zip = `boosty-boost-chrome-${version}.zip`;
  return {
    tag_name: tag,
    name: `Release ${tag}`,
    body: "- Fixed things\n- <b>not html</b>",
    html_url: `https://github.com/HardDie/boosty-boost/releases/tag/${tag}`,
    assets: [
      { name: zip, browser_download_url: `https://github.com/dl/${zip}` },
      { name: "SHA256SUMS", browser_download_url: "https://github.com/dl/SHA256SUMS" },
    ],
    ...extra,
  };
}

export function memoryArea(initial: Record<string, unknown> = {}): KeyValueArea & {
  data: Record<string, unknown>;
} {
  const data = { ...initial };
  return {
    data,
    get: (key) => Promise.resolve(key in data ? { [key]: data[key] } : {}),
    set: (items) => {
      Object.assign(data, items);
      return Promise.resolve();
    },
  };
}

/** A fake native or runtime port; tests drive both ends. */
export class FakePort {
  readonly posted: object[] = [];
  disconnected = false;
  private readonly messageListeners: ((message: unknown) => void)[] = [];
  private readonly disconnectListeners: ((error: string | undefined) => void)[] = [];

  postMessage(message: object): void {
    if (this.disconnected) {
      throw new Error("Attempting to use a disconnected port object");
    }
    this.posted.push(message);
  }

  onMessage(listener: (message: unknown) => void): void {
    this.messageListeners.push(listener);
  }

  onDisconnect(listener: (error: string | undefined) => void): void {
    this.disconnectListeners.push(listener);
  }

  disconnect(): void {
    this.disconnected = true;
  }

  /** Delivers a message from the other end. */
  reply(message: unknown): void {
    for (const listener of this.messageListeners) {
      listener(message);
    }
  }

  /** Closes the port from the other end. */
  drop(error?: string): void {
    this.disconnected = true;
    for (const listener of this.disconnectListeners) {
      listener(error);
    }
  }
}
