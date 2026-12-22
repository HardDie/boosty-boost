/**
 * Reads the Boosty access token from the `auth` cookie of boosty.to.
 * The site keeps URL-encoded JSON there: `{"accessToken": "…", …}`.
 * Null when anonymous or unreadable.
 */
export function readAccessToken(cookie: string): string | null {
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name !== "auth") {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(decodeURIComponent(rest.join("=")));
      if (typeof parsed === "object" && parsed !== null && "accessToken" in parsed) {
        const token = parsed.accessToken;
        return typeof token === "string" && token !== "" ? token : null;
      }
    } catch {
      return null;
    }
    return null;
  }
  return null;
}

/**
 * The viewer's token from the page cookie, read at each call.
 * The site refreshes the token in place, so it is never cached.
 */
export function cookieAccessToken(): string | null {
  return typeof document === "undefined" ? null : readAccessToken(document.cookie);
}
