import { describe, expect, it } from "vitest";

import { rangeToQuery, type RangeRequest, rewriteHost, withBytesParam } from "./request-filter";

const BASE = "https://vd549.okcdn.ru/?expires=1&type=4&sig=a_b-c&ct=11&id=19";

describe("withBytesParam", () => {
  it("appends the range after the signed params", () => {
    expect(withBytesParam(BASE, "0-894")).toBe(`${BASE}&bytes=0-894`);
  });

  it("keeps other params byte for byte", () => {
    const odd = "https://h.okcdn.ru/?sig=a%2Fb~c+d&x=&&y=1";
    expect(withBytesParam(odd, "0-1")).toBe("https://h.okcdn.ru/?sig=a%2Fb~c+d&x=&y=1&bytes=0-1");
  });

  it("replaces an old range and keeps the path and hash", () => {
    expect(withBytesParam("https://h.okcdn.ru/v?bytes=1-2&a=1#x", "5-")).toBe(
      "https://h.okcdn.ru/v?a=1&bytes=5-#x",
    );
    expect(withBytesParam("https://h.okcdn.ru/v", "0-1")).toBe("https://h.okcdn.ru/v?bytes=0-1");
  });
});

describe("rangeToQuery", () => {
  it("moves a Range header into the query", () => {
    const request: RangeRequest = { uris: [BASE, BASE], headers: { Range: "bytes=895-6674" } };
    expect(rangeToQuery(request)).toBe(true);
    expect(request.headers).toEqual({});
    expect(request.uris).toEqual([`${BASE}&bytes=895-6674`, `${BASE}&bytes=895-6674`]);
  });

  it("accepts any header case and open ranges", () => {
    const request: RangeRequest = { uris: [BASE], headers: { range: " bytes=10- " } };
    expect(rangeToQuery(request)).toBe(true);
    expect(request.uris[0]).toBe(`${BASE}&bytes=10-`);
  });

  it("leaves requests without a simple range alone", () => {
    const none: RangeRequest = { uris: [BASE], headers: {} };
    expect(rangeToQuery(none)).toBe(false);
    const multi: RangeRequest = { uris: [BASE], headers: { Range: "bytes=0-1,5-6" } };
    expect(rangeToQuery(multi)).toBe(false);
    expect(multi.headers).toEqual({ Range: "bytes=0-1,5-6" });
    expect(multi.uris).toEqual([BASE]);
  });
});

describe("rewriteHost", () => {
  const rule = { from: ["vd549.okcdn.ru"], to: "vd363.okcdn.ru" };

  it("moves a listed host to the target and keeps the rest byte for byte", () => {
    const request: RangeRequest = { uris: [`${BASE}&bytes=0-1`], headers: {} };
    expect(rewriteHost(request, rule)).toBe(true);
    expect(request.uris).toEqual([
      "https://vd363.okcdn.ru/?expires=1&type=4&sig=a_b-c&ct=11&id=19&bytes=0-1",
    ]);
  });

  it("leaves other hosts, bad URIs and a missing rule alone", () => {
    const other = "https://api.boosty.to/v1/x";
    const request: RangeRequest = { uris: [other, "not a url"], headers: {} };
    expect(rewriteHost(request, rule)).toBe(false);
    expect(request.uris).toEqual([other, "not a url"]);
    const same: RangeRequest = { uris: [BASE], headers: {} };
    expect(rewriteHost(same, null)).toBe(false);
    expect(same.uris).toEqual([BASE]);
  });

  it("matches the host case-insensitively and keeps the port and path", () => {
    const request: RangeRequest = { uris: ["https://VD549.okcdn.ru:8443/v.mpd?a=1"], headers: {} };
    expect(rewriteHost(request, rule)).toBe(true);
    expect(request.uris).toEqual(["https://vd363.okcdn.ru:8443/v.mpd?a=1"]);
  });
});
