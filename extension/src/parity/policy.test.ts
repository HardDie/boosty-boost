import { describe, expect, it } from "vitest";

import { DEFAULT_CONFIG } from "../player/recovery/config";
import { REQUEST_POLICY, shakaConfig, worstCaseMediaRequests } from "./policy";

describe("REQUEST_POLICY", () => {
  it("keeps the ADR 009 rules", () => {
    expect(REQUEST_POLICY).toMatchObject({
      preferredStream: "dash",
      fallbackStreams: ["hls", "mp4"],
      maxBufferAheadSec: 60,
      parallelQualityFetch: false,
      loadBeforePlay: false,
      capQualityToPlayerSize: true,
      customCdnHeaders: false,
      byteRangeAsQuery: true,
    });
  });
});

describe("shakaConfig", () => {
  it("maps the policy to Shaka options", () => {
    const config = shakaConfig();
    expect(config.streaming.bufferingGoal).toBe(60);
    expect(config.streaming.rebufferingGoal).toBe(2);
    expect(config.streaming.segmentPrefetchLimit).toBe(0);
    expect(config.streaming.maxDisabledTime).toBe(0);
    expect(config.streaming.retryParameters).toMatchObject({
      maxAttempts: 3,
      baseDelay: 1000,
      backoffFactor: 2,
      timeout: 120_000,
    });
    expect(config.manifest.retryParameters.maxAttempts).toBe(2);
    expect(config.manifest.retryParameters.timeout).toBe(20_000);
    expect(config.manifest.dash.ignoreMinBufferTime).toBe(true);
    expect(config.abr).toEqual({ enabled: true, restrictToElementSize: true });
  });

  it("follows a custom policy", () => {
    const config = shakaConfig({ ...REQUEST_POLICY, maxBufferAheadSec: 30, mediaRetries: 0 });
    expect(config.streaming.bufferingGoal).toBe(30);
    expect(config.streaming.retryParameters.maxAttempts).toBe(1);
  });

  it("stops doubling when the last delay would pass the cap", () => {
    const config = shakaConfig({ ...REQUEST_POLICY, mediaRetries: 5 });
    expect(config.streaming.retryParameters.backoffFactor).toBe(1);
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
