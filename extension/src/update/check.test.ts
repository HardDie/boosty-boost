import { describe, expect, it } from "vitest";

import { checkForUpdate } from "./check";
import type { FetchFn } from "./github";
import { fetchReturning, jsonResponse, releaseJson } from "./testing";

const NOW = 1_800_000_000_000;
const deps = (fetchFn: FetchFn) => ({ fetch: fetchFn, now: () => NOW });

describe("checkForUpdate", () => {
  it("reports an available update with assets", async () => {
    const result = await checkForUpdate(
      "1.0.0",
      deps(fetchReturning(jsonResponse(releaseJson("v1.1.0")))),
    );
    expect(result).toEqual({
      status: "available",
      current: "1.0.0",
      latest: "1.1.0",
      changelog: "- Fixed things\n- <b>not html</b>",
      releaseUrl: "https://github.com/HardDie/boosty-boost/releases/tag/v1.1.0",
      assetUrl: "https://github.com/dl/boosty-boost-chrome-1.1.0.zip",
      checksumUrl: "https://github.com/dl/SHA256SUMS",
      checkedAt: NOW,
    });
  });

  it("reports available without assets", async () => {
    const body = releaseJson("v2.0.0", { assets: [] });
    const result = await checkForUpdate("1.0.0", deps(fetchReturning(jsonResponse(body))));
    expect(result.status).toBe("available");
    expect(result).not.toHaveProperty("assetUrl");
    expect(result).not.toHaveProperty("checksumUrl");
  });

  it.each(["v1.0.0", "v0.9.9"])("is up to date when latest is %s", async (tag) => {
    const result = await checkForUpdate(
      "1.0.0",
      deps(fetchReturning(jsonResponse(releaseJson(tag)))),
    );
    expect(result).toEqual({
      status: "up-to-date",
      current: "1.0.0",
      latest: tag.slice(1),
      checkedAt: NOW,
    });
  });

  it("is up to date when no release exists", async () => {
    const result = await checkForUpdate(
      "1.0.0",
      deps(fetchReturning(new Response("", { status: 404 }))),
    );
    expect(result).toEqual({ status: "up-to-date", current: "1.0.0", checkedAt: NOW });
  });

  it("rejects a bad installed version without fetching", async () => {
    const result = await checkForUpdate(
      "dev",
      deps(() => Promise.reject(new Error("unused"))),
    );
    expect(result).toMatchObject({ status: "error", error: { kind: "bad-current-version" } });
  });

  it("rejects a non-semver tag", async () => {
    const result = await checkForUpdate(
      "1.0.0",
      deps(fetchReturning(jsonResponse(releaseJson("v2.0.0-rc.1")))),
    );
    expect(result).toMatchObject({ status: "error", error: { kind: "invalid" } });
  });

  it.each([
    [new Response("", { status: 429 }), "rate-limited", "retry later"],
    [
      new Response("", {
        status: 403,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1700000000" },
      }),
      "rate-limited",
      "2023-11-14",
    ],
    [new Response("", { status: 502 }), "http-error", "HTTP 502"],
    [new Response("[]"), "invalid", "Unexpected GitHub response"],
  ])("maps failures (%#)", async (response, kind, text) => {
    const result = await checkForUpdate("1.0.0", deps(fetchReturning(response)));
    expect(result).toMatchObject({ status: "error", error: { kind } });
    expect(result.status === "error" && result.error.message).toContain(text);
  });

  it("maps network errors", async () => {
    const result = await checkForUpdate(
      "1.0.0",
      deps(() => Promise.reject(new Error("offline"))),
    );
    expect(result).toMatchObject({
      status: "error",
      error: { kind: "network", message: "Network error: offline" },
    });
  });
});
