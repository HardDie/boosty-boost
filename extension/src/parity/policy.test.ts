import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG } from "../player/recovery/config";
import { hlsRequestConfig, REQUEST_POLICY, worstCaseMediaRequests } from "./policy";

describe("REQUEST_POLICY", () => {
  it("keeps the ADR 009 rules", () => {
    expect(REQUEST_POLICY).toMatchObject({
      preferredStream: "hls",
      fallbackStream: "mp4",
      maxBufferAheadSec: 60,
      parallelQualityFetch: false,
      loadBeforePlay: false,
      capQualityToPlayerSize: true,
      customCdnHeaders: false,
    });
  });
});

describe("hlsRequestConfig", () => {
  it("maps the policy to hls.js options", () => {
    const config = hlsRequestConfig();
    expect(config.autoStartLoad).toBe(false);
    expect(config.startFragPrefetch).toBe(false);
    expect(config.testBandwidth).toBe(false);
    expect(config.capLevelToPlayerSize).toBe(true);
    expect(config.maxBufferLength).toBe(60);
    expect(config.maxMaxBufferLength).toBe(60);
    expect(config.fragLoadPolicy.default.errorRetry).toEqual({
      maxNumRetry: 2,
      retryDelayMs: 1000,
      maxRetryDelayMs: 8000,
    });
    expect(config.fragLoadPolicy.default.timeoutRetry.maxNumRetry).toBe(2);
    expect(config.manifestLoadPolicy.default.errorRetry.maxNumRetry).toBe(1);
    expect(config.playlistLoadPolicy.default.maxLoadTimeMs).toBe(20_000);
  });

  it("follows a custom policy", () => {
    const config = hlsRequestConfig({ ...REQUEST_POLICY, maxBufferAheadSec: 30, mediaRetries: 0 });
    expect(config.maxBufferLength).toBe(30);
    expect(config.fragLoadPolicy.default.errorRetry.maxNumRetry).toBe(0);
  });
});

describe("worstCaseMediaRequests", () => {
  it("stays bounded with ADR 005 defaults", () => {
    expect(worstCaseMediaRequests(DEFAULT_CONFIG)).toBe(33);
    expect(worstCaseMediaRequests({ maxAttempts: 0 }, { ...REQUEST_POLICY, mediaRetries: 0 })).toBe(
      1,
    );
  });
});
