import { describe, expect, it } from "vitest";

import {
  errorDetail,
  isEngineError,
  isInterruption,
  isUnsupportedSource,
  mapEngineError,
  toEngineError,
} from "./errors";
import type { EngineError } from "./types";

const URI = "https://vd1.okcdn.ru/?id=1&bytes=0-99";

function err(category: number, code: number, data: unknown[] = [], severity = 2): EngineError {
  return { category, code, severity, data };
}

describe("isEngineError and toEngineError", () => {
  it("recognizes Shaka-shaped errors", () => {
    expect(isEngineError(err(1, 1001))).toBe(true);
    expect(isEngineError(null)).toBe(false);
    expect(isEngineError("x")).toBe(false);
    expect(isEngineError({ category: 1, code: "x", severity: 2 })).toBe(false);
  });

  it("wraps other values as critical category 0", () => {
    expect(toEngineError(new Error("boom"))).toEqual({
      category: 0,
      code: 0,
      severity: 2,
      data: ["boom"],
    });
    expect(toEngineError("text").data).toEqual(["text"]);
    expect(toEngineError({ category: 3, code: 3016, severity: 2 }).data).toEqual([]);
    expect(toEngineError(err(1, 1001, [URI])).data).toEqual([URI]);
  });
});

describe("classification", () => {
  it("treats our own load, abort and destroy as interruptions", () => {
    expect(isInterruption(err(7, 7000))).toBe(true);
    expect(isInterruption(err(7, 7001))).toBe(true);
    expect(isInterruption(err(7, 7003))).toBe(true);
    expect(isInterruption(err(7, 7002))).toBe(false);
    expect(isInterruption(err(1, 7000))).toBe(false);
  });

  it("treats manifest and media errors as an unsupported source", () => {
    expect(isUnsupportedSource(err(4, 4032))).toBe(true);
    expect(isUnsupportedSource(err(3, 3016))).toBe(true);
    expect(isUnsupportedSource(err(1, 1001))).toBe(false);
  });

  it("names errors by category and code", () => {
    expect(errorDetail(err(1, 1001))).toBe("shaka 1/1001");
  });
});

describe("mapEngineError", () => {
  it("maps a bad HTTP status on a segment", () => {
    expect(mapEngineError(err(1, 1001, [URI, 403, "", {}, 1]), 12)).toEqual({
      type: "networkError",
      kind: "segment",
      fatal: true,
      httpStatus: 403,
      host: "vd1.okcdn.ru",
      detail: "shaka 1/1001",
    });
  });

  it("maps a manifest HTTP error, a timeout and other requests", () => {
    expect(mapEngineError(err(1, 1002, [URI, new Error("x"), 0], 1), 0)).toMatchObject({
      kind: "manifest",
      fatal: false,
      httpStatus: undefined,
    });
    expect(mapEngineError(err(1, 1003, [URI, 1]), 0)).toMatchObject({ kind: "timeout" });
    expect(mapEngineError(err(1, 1001, [URI, 500, "", {}, 3]), 0)).toMatchObject({
      kind: "other",
      httpStatus: 500,
    });
    expect(mapEngineError(err(1, 1007, [42]), 0)).toMatchObject({
      kind: "other",
      host: undefined,
    });
    expect(mapEngineError(err(1, 1001, ["not a url", "403"]), 0)).toMatchObject({
      host: undefined,
      httpStatus: undefined,
    });
  });

  it("maps manifest parse errors to fatal manifest errors", () => {
    expect(mapEngineError(err(4, 4001), 5)).toEqual({
      type: "networkError",
      kind: "manifest",
      fatal: true,
      detail: "shaka 4/4001",
    });
  });

  it("maps media and streaming errors with the position", () => {
    expect(mapEngineError(err(3, 3016), 42)).toEqual({
      type: "mediaError",
      fatal: true,
      position: 42,
      detail: "shaka 3/3016",
    });
    expect(mapEngineError(err(5, 5006, [], 1), 1)).toMatchObject({
      type: "mediaError",
      fatal: false,
    });
  });

  it("ignores text, player and unknown errors", () => {
    expect(mapEngineError(err(2, 2001), 0)).toBeNull();
    expect(mapEngineError(err(7, 7000), 0)).toBeNull();
    expect(mapEngineError(err(0, 0), 0)).toBeNull();
  });
});
