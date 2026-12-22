import { describe, expect, it, vi } from "vitest";

import {
  LATEST_RELEASE_URL,
  chromeZipName,
  fetchLatestRelease,
  pickAssets,
  type ReleaseAsset,
} from "./github";
import { fetchReturning, jsonResponse, releaseJson } from "./testing";

describe("fetchLatestRelease", () => {
  it("requests the latest release endpoint", async () => {
    const fetchFn = vi.fn(fetchReturning(jsonResponse(releaseJson("v1.0.0"))));
    await fetchLatestRelease(fetchFn);
    expect(fetchFn).toHaveBeenCalledWith(
      LATEST_RELEASE_URL,
      expect.objectContaining({ cache: "no-store" }),
    );
    expect(LATEST_RELEASE_URL).toBe(
      "https://api.github.com/repos/HardDie/boosty-boost/releases/latest",
    );
  });

  it("parses a release", async () => {
    const result = await fetchLatestRelease(fetchReturning(jsonResponse(releaseJson("v1.2.3"))));
    expect(result).toMatchObject({
      kind: "ok",
      release: {
        tag: "v1.2.3",
        name: "Release v1.2.3",
        changelog: expect.stringContaining("Fixed") as unknown,
      },
    });
  });

  it("defaults a missing name and body", async () => {
    const body = releaseJson("v1.2.3", { name: null, body: null });
    const result = await fetchLatestRelease(fetchReturning(jsonResponse(body)));
    expect(result).toMatchObject({ kind: "ok", release: { name: "v1.2.3", changelog: "" } });
  });

  it("maps 404 to no-release", async () => {
    const result = await fetchLatestRelease(fetchReturning(new Response("", { status: 404 })));
    expect(result).toEqual({ kind: "no-release" });
  });

  it("maps 403 with no remaining quota to rate-limited", async () => {
    const response = new Response("", {
      status: 403,
      headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" },
    });
    const result = await fetchLatestRelease(fetchReturning(response));
    expect(result).toEqual({ kind: "rate-limited", resetAt: 1_700_000_000_000 });
  });

  it("maps 429 without reset to rate-limited", async () => {
    const result = await fetchLatestRelease(fetchReturning(new Response("", { status: 429 })));
    expect(result).toEqual({ kind: "rate-limited" });
  });

  it("maps a plain 403 to http-error", async () => {
    const result = await fetchLatestRelease(fetchReturning(new Response("", { status: 403 })));
    expect(result).toEqual({ kind: "http-error", status: 403 });
  });

  it("maps 500 to http-error", async () => {
    const result = await fetchLatestRelease(fetchReturning(new Response("", { status: 500 })));
    expect(result).toEqual({ kind: "http-error", status: 500 });
  });

  it("maps a thrown fetch to network", async () => {
    const result = await fetchLatestRelease(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(result).toEqual({ kind: "network", message: "Failed to fetch" });
  });

  it("maps a non-Error rejection to network", async () => {
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
    const result = await fetchLatestRelease(() => Promise.reject("offline"));
    expect(result).toEqual({ kind: "network", message: "offline" });
  });

  it("maps bad JSON to invalid", async () => {
    const result = await fetchLatestRelease(fetchReturning(new Response("{not json")));
    expect(result).toMatchObject({
      kind: "invalid",
      message: expect.stringContaining("Bad JSON") as unknown,
    });
  });

  it("maps a wrong shape to invalid", async () => {
    const result = await fetchLatestRelease(fetchReturning(jsonResponse({ tag_name: 1 })));
    expect(result.kind).toBe("invalid");
  });
});

describe("pickAssets", () => {
  const asset = (name: string): ReleaseAsset => ({
    name,
    browser_download_url: `https://github.com/dl/${name}`,
  });

  it("names the chrome zip", () => {
    expect(chromeZipName("1.2.3")).toBe("boosty-boost-chrome-1.2.3.zip");
  });

  it("prefers the per-zip checksum", () => {
    const zip = asset("boosty-boost-chrome-1.2.3.zip");
    const sha = asset("boosty-boost-chrome-1.2.3.zip.sha256");
    const sums = asset("SHA256SUMS");
    expect(pickAssets([sums, zip, sha], "1.2.3")).toEqual({ zip, checksum: sha });
  });

  it("falls back to SHA256SUMS", () => {
    const zip = asset("boosty-boost-chrome-1.2.3.zip");
    const sums = asset("SHA256SUMS");
    expect(pickAssets([zip, sums], "1.2.3")).toEqual({ zip, checksum: sums });
  });

  it("returns nothing for unrelated assets", () => {
    expect(pickAssets([asset("boosty-boost-chrome-1.2.2.zip")], "1.2.3")).toEqual({});
  });
});
