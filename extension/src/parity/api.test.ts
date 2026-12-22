import { describe, expect, it } from "vitest";

import {
  beaconClientInfo,
  boostyHeaders,
  clientInfoBody,
  clientInfoUrl,
  postClientInfo,
  putTimecode,
  readAccessToken,
  readClientId,
  timecodeUrl,
} from "./api";
import { decodeStats, FAKE_CLIENT_ID, TEST_VIDEO, testDeps, testViewer } from "./testing";
import { clientInfoItem } from "./video-stats";

const item = clientInfoItem("VIDEO_PAUSED", { data2: "12.5" }, TEST_VIDEO, testViewer());

describe("urls", () => {
  it("builds the timecode url", () => {
    expect(timecodeUrl("a/b")).toBe("https://api.boosty.to/v1/viewstat/video/a%2Fb/timecode/");
    expect(timecodeUrl("x", "http://t")).toBe("http://t/v1/viewstat/video/x/timecode/");
  });

  it("builds the client info url", () => {
    expect(clientInfoUrl()).toBe("https://api.boosty.to/v1/stat/founder_client_info/");
  });
});

describe("boostyHeaders", () => {
  it("adds the web app headers", () => {
    expect(boostyHeaders(testViewer())).toEqual({
      Accept: "application/json, text/plain, */*",
      "Content-Type": "application/x-www-form-urlencoded",
      "X-App": "web",
      "X-Referer": "",
      "X-From-Id": FAKE_CLIENT_ID,
      "X-Locale": "en_US",
    });
  });

  it("omits unknown id and locale", () => {
    const headers = boostyHeaders(testViewer({ clientId: null, locale: null }));
    expect(headers).not.toHaveProperty("X-From-Id");
    expect(headers).not.toHaveProperty("X-Locale");
  });
});

describe("clientInfoBody", () => {
  it("sends one item as an object", () => {
    expect(decodeStats(clientInfoBody([item]).toString())).toEqual(item);
  });

  it("sends more items as an array", () => {
    expect(decodeStats(clientInfoBody([item, item]).toString())).toEqual([item, item]);
  });
});

describe("putTimecode", () => {
  it("sends a form PUT without auth when anonymous", async () => {
    const deps = testDeps();
    await expect(putTimecode("vid-1", 59, testViewer(), deps)).resolves.toBe(true);
    expect(deps.calls).toHaveLength(1);
    const call = deps.calls[0];
    expect(call?.method).toBe("PUT");
    expect(call?.url).toBe("https://api.boosty.to/v1/viewstat/video/vid-1/timecode/");
    expect(call?.body).toBe("time_code=59");
    expect(call?.headers).not.toHaveProperty("Authorization");
  });

  it("adds a bearer token when signed in", async () => {
    const deps = testDeps();
    await putTimecode("v", 1, testViewer({ accessToken: () => "FAKE_TOKEN" }), deps);
    expect(deps.calls[0]?.headers["Authorization"]).toBe("Bearer FAKE_TOKEN");
  });

  it("reports HTTP errors and resolves false", async () => {
    const deps = testDeps(500);
    await expect(putTimecode("v", 1, testViewer(), deps)).resolves.toBe(false);
    expect(deps.errors[0]?.what).toBe("timecode");
    expect(String(deps.errors[0]?.error)).toContain("HTTP 500");
  });

  it("reports a rejected fetch and resolves false", async () => {
    const deps = { ...testDeps(), fetch: () => Promise.reject(new Error("offline")) };
    await expect(putTimecode("v", 1, testViewer(), deps)).resolves.toBe(false);
    expect(deps.errors[0]?.error).toBeInstanceOf(Error);
  });

  it("works without an error callback", async () => {
    const base = testDeps(500);
    const deps = { fetch: base.fetch, beacon: base.beacon, clock: base.clock };
    await expect(putTimecode("v", 1, testViewer(), deps)).resolves.toBe(false);
  });
});

describe("postClientInfo", () => {
  it("posts the form without auth", async () => {
    const deps = testDeps();
    const viewer = testViewer({ accessToken: () => "FAKE_TOKEN" });
    await expect(postClientInfo([item], viewer, deps)).resolves.toBe(true);
    const call = deps.calls[0];
    expect(call?.method).toBe("POST");
    expect(call?.url).toBe("https://api.boosty.to/v1/stat/founder_client_info/");
    expect(call?.headers).not.toHaveProperty("Authorization");
    expect(decodeStats(call?.body ?? "")).toEqual(item);
  });
});

describe("beaconClientInfo", () => {
  it("sends the form as a beacon", () => {
    const deps = testDeps();
    expect(beaconClientInfo([item], deps)).toBe(true);
    expect(deps.beacons[0]?.url).toBe("https://api.boosty.to/v1/stat/founder_client_info/");
    expect(decodeStats(deps.beacons[0]?.body ?? "")).toEqual(item);
  });

  it("reports a throwing beacon", () => {
    const deps = {
      ...testDeps(),
      beacon: () => {
        throw new Error("no beacon");
      },
    };
    expect(beaconClientInfo([item], deps)).toBe(false);
    expect(deps.errors[0]?.what).toBe("client-info-beacon");
  });

  it("survives a throwing beacon without an error callback", () => {
    const base = testDeps();
    const deps = {
      fetch: base.fetch,
      clock: base.clock,
      beacon: () => {
        throw new Error("no beacon");
      },
    };
    expect(beaconClientInfo([item], deps)).toBe(false);
  });
});

describe("readClientId", () => {
  const storage = (value: string | null) => ({ getItem: () => value });

  it("reads a raw id", () => {
    expect(readClientId(storage(FAKE_CLIENT_ID))).toBe(FAKE_CLIENT_ID);
  });

  it("strips JSON quotes", () => {
    expect(readClientId(storage(`"${FAKE_CLIENT_ID}"`))).toBe(FAKE_CLIENT_ID);
  });

  it("returns null for missing or empty values", () => {
    expect(readClientId(storage(null))).toBeNull();
    expect(readClientId(storage(""))).toBeNull();
    expect(readClientId(storage('""'))).toBeNull();
  });

  it("returns null when storage throws", () => {
    const broken = {
      getItem: (): string | null => {
        throw new Error("denied");
      },
    };
    expect(readClientId(broken)).toBeNull();
  });
});

describe("readAccessToken", () => {
  const auth = (value: unknown) => `auth=${encodeURIComponent(JSON.stringify(value))}`;

  it("reads the token from the auth cookie", () => {
    expect(readAccessToken(`a=1; ${auth({ accessToken: "tok", expiresAt: 1 })}; b=2`)).toBe("tok");
  });

  it("returns null when anonymous or broken", () => {
    expect(readAccessToken("")).toBeNull();
    expect(readAccessToken("other=1")).toBeNull();
    expect(readAccessToken("auth=%7Bbroken")).toBeNull();
    expect(readAccessToken(auth({ accessToken: "" }))).toBeNull();
    expect(readAccessToken(auth({ accessToken: 5 }))).toBeNull();
    expect(readAccessToken(auth({ refreshToken: "x" }))).toBeNull();
    expect(readAccessToken(auth(null))).toBeNull();
  });
});
