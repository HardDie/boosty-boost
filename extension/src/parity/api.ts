import { BOOSTY_API_BASE } from "../boosty/api";
import type { ClientInfoItem, ParityDeps, ParityViewer } from "./types";

/** Path of the resume-position call; `{videoId}` is the block id. */
export function timecodeUrl(videoId: string, apiBase = BOOSTY_API_BASE): string {
  return `${apiBase}/v1/viewstat/video/${encodeURIComponent(videoId)}/timecode/`;
}

/** Path of Boosty's own batched client stats. */
export function clientInfoUrl(apiBase = BOOSTY_API_BASE): string {
  return `${apiBase}/v1/stat/founder_client_info/`;
}

/** Headers Boosty's web app adds to every API call (ADR 009). */
export function boostyHeaders(viewer: ParityViewer): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json, text/plain, */*",
    "Content-Type": "application/x-www-form-urlencoded",
    "X-App": "web",
    "X-Referer": "",
  };
  if (viewer.clientId !== null) {
    headers["X-From-Id"] = viewer.clientId;
  }
  if (viewer.locale !== null) {
    headers["X-Locale"] = viewer.locale;
  }
  return headers;
}

/** Form body of a stats call: one item as an object, more as an array. */
export function clientInfoBody(items: readonly ClientInfoItem[]): URLSearchParams {
  const payload = items.length === 1 ? items[0] : items;
  return new URLSearchParams({ data: JSON.stringify(payload) });
}

async function send(
  what: string,
  url: string,
  init: RequestInit,
  deps: ParityDeps,
): Promise<boolean> {
  try {
    const response = await deps.fetch(url, init);
    if (!response.ok) {
      deps.onError?.(what, new Error(`HTTP ${String(response.status)}`));
      return false;
    }
    return true;
  } catch (error) {
    deps.onError?.(what, error);
    return false;
  }
}

/**
 * `PUT /v1/viewstat/video/{id}/timecode/` with `time_code=<int>`.
 * Adds `Authorization` only when the viewer has a token. Never throws.
 */
export function putTimecode(
  videoId: string,
  seconds: number,
  viewer: ParityViewer,
  deps: ParityDeps,
): Promise<boolean> {
  const headers = boostyHeaders(viewer);
  const token = viewer.accessToken();
  if (token !== null) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return send(
    "timecode",
    timecodeUrl(videoId, deps.apiBase),
    {
      method: "PUT",
      headers,
      body: new URLSearchParams({ time_code: String(seconds) }),
    },
    deps,
  );
}

/** `POST /v1/stat/founder_client_info/`; never sends `Authorization`. Never throws. */
export function postClientInfo(
  items: readonly ClientInfoItem[],
  viewer: ParityViewer,
  deps: ParityDeps,
): Promise<boolean> {
  return send(
    "client-info",
    clientInfoUrl(deps.apiBase),
    { method: "POST", headers: boostyHeaders(viewer), body: clientInfoBody(items) },
    deps,
  );
}

/** Same call as a beacon, for page hide; beacons carry no custom headers. */
export function beaconClientInfo(items: readonly ClientInfoItem[], deps: ParityDeps): boolean {
  try {
    return deps.beacon(clientInfoUrl(deps.apiBase), clientInfoBody(items));
  } catch (error) {
    deps.onError?.("client-info-beacon", error);
    return false;
  }
}

/**
 * Reads Boosty's device id from page local storage.
 * The site may store it raw or JSON-quoted; empty means none.
 */
export function readClientId(storage: Pick<Storage, "getItem">): string | null {
  let raw: string | null;
  try {
    raw = storage.getItem("_clientId");
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  let value = raw.trim();
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.slice(1, -1);
  }
  return value === "" ? null : value;
}

/**
 * Reads the Boosty access token from the `auth` cookie of boosty.to.
 * The site keeps URL-encoded JSON there: `{"accessToken": "…", …}`.
 * Null when anonymous or unreadable.
 */
export function readAccessToken(cookie: string): string | null {
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== "auth") {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(rest.join("=")));
      if (typeof parsed === "object" && parsed !== null && "accessToken" in parsed) {
        const token = parsed.accessToken;
        return typeof token === "string" && token !== "" ? token : null;
      }
    } catch {
      return null;
    }
    return null;
  }
  return null;
}
