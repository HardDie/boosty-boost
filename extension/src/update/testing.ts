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
