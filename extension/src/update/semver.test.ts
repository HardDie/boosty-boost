import { describe, expect, it } from "vitest";

import { compareVersions, formatVersion, parseVersion } from "./semver";

describe("parseVersion", () => {
  it.each([
    ["v1.2.3", { major: 1, minor: 2, patch: 3 }],
    ["1.2.3", { major: 1, minor: 2, patch: 3 }],
    [" v0.10.0 ", { major: 0, minor: 10, patch: 0 }],
    ["v10.20.30", { major: 10, minor: 20, patch: 30 }],
  ])("parses %s", (input, expected) => {
    expect(parseVersion(input)).toEqual(expected);
  });

  it.each(["", "v1.2", "1.2.3.4", "v1.2.3-rc.1", "v1.2.3+build", "vv1.2.3", "01.2.3", "a.b.c"])(
    "rejects %j",
    (input) => {
      expect(parseVersion(input)).toBeUndefined();
    },
  );
});

describe("compareVersions", () => {
  const v = (s: string) => {
    const parsed = parseVersion(s);
    if (parsed === undefined) {
      throw new Error(s);
    }
    return parsed;
  };

  it.each([
    ["1.0.0", "1.0.0", 0],
    ["1.0.1", "1.0.0", 1],
    ["1.1.0", "1.0.9", 1],
    ["2.0.0", "1.9.9", 1],
    ["0.9.0", "0.10.0", -1],
    ["1.2.3", "1.2.4", -1],
  ])("%s vs %s", (a, b, sign) => {
    expect(Math.sign(compareVersions(v(a), v(b)))).toBe(sign);
  });
});

describe("formatVersion", () => {
  it("drops the prefix", () => {
    expect(formatVersion({ major: 1, minor: 2, patch: 3 })).toBe("1.2.3");
  });
});
