import { describe, expect, it } from "vitest";

import { isSecretParam, maskText } from "./mask";

describe("isSecretParam", () => {
  it.each(["sig", "SIG", "srcIp", "token", "access_token", "refreshToken", "signature", "key"])(
    "treats %s as a secret",
    (name) => {
      expect(isSecretParam(name)).toBe(true);
    },
  );

  it.each(["expires", "id", "ct", "bytes", "type"])("keeps %s", (name) => {
    expect(isSecretParam(name)).toBe(false);
  });
});

describe("maskText", () => {
  it("masks signatures and client IPs in CDN URLs", () => {
    const url =
      "https://vd1.okcdn.ru/?expires=1766&srcIp=1.2.3.4&ct=11&sig=AbC_d-1&id=42&bytes=0-894";
    expect(maskText(`failed ${url} now`)).toBe(
      "failed https://vd1.okcdn.ru/?expires=1766&srcIp=***&ct=11&sig=***&id=42&bytes=0-894 now",
    );
  });

  it("masks relative queries and tokens", () => {
    expect(maskText("?sig=x&access_token=y#frag")).toBe("?sig=***&access_token=***#frag");
  });

  it("masks bearer tokens", () => {
    expect(maskText("Authorization: Bearer abc.def")).toBe("Authorization: Bearer ***");
  });

  it.each([
    ['{"Authorization":"Bearer eyJ.fake"}', '{"Authorization":"Bearer ***"}'],
    ['{"authorization": "eyJ.fake"}', '{"authorization": "***"}'],
    ["Authorization: eyJ.fake next", "Authorization: *** next"],
    ["authorization=eyJ.fake", "authorization=***"],
  ])("masks the Authorization value in %s", (input, expected) => {
    expect(maskText(input)).toBe(expected);
  });

  it("leaves plain text alone", () => {
    expect(maskText("Network lost, retrying in 4 s (a=b)")).toBe(
      "Network lost, retrying in 4 s (a=b)",
    );
  });
});
