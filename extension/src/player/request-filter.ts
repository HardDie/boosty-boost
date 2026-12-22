/**
 * Moves byte ranges from the `Range` header into the `bytes=A-B` query
 * parameter, the form Boosty's original player sends to the CDN (ADR 009).
 * The CDN answers `200` with exactly those bytes.
 */

/** The part of a Shaka `Request` the filter changes. */
export interface RangeRequest {
  uris: string[];
  headers: Record<string, string>;
}

const RANGE_RE = /^bytes=(\d+-\d*)$/;

/**
 * Sets or replaces the `bytes` query parameter of `uri`.
 * Other params stay byte for byte: re-encoding them could break `sig`.
 */
export function withBytesParam(uri: string, range: string): string {
  const hashAt = uri.indexOf("#");
  const hash = hashAt < 0 ? "" : uri.slice(hashAt);
  const rest = hashAt < 0 ? uri : uri.slice(0, hashAt);
  const queryAt = rest.indexOf("?");
  const base = queryAt < 0 ? rest : rest.slice(0, queryAt);
  const params =
    queryAt < 0
      ? []
      : rest
          .slice(queryAt + 1)
          .split("&")
          .filter((param) => param !== "" && !param.startsWith("bytes="));
  params.push(`bytes=${range}`);
  return `${base}?${params.join("&")}${hash}`;
}

/**
 * Rewrites one request in place. Returns true when it moved a range.
 * A header that is not a single `bytes=A-B` or `bytes=A-` range stays.
 */
export function rangeToQuery(request: RangeRequest): boolean {
  const name = Object.keys(request.headers).find((key) => key.toLowerCase() === "range");
  if (name === undefined) {
    return false;
  }
  const match = RANGE_RE.exec((request.headers[name] ?? "").trim());
  const range = match?.[1];
  if (range === undefined) {
    return false;
  }
  request.uris = request.uris.map((uri) => withBytesParam(uri, range));
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete -- header names are dynamic
  delete request.headers[name];
  return true;
}
