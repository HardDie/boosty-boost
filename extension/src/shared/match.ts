/** Hostname of the site the extension works on. */
export const BOOSTY_HOST = "boosty.to";

/**
 * Tells whether a URL belongs to boosty.to itself.
 * Subdomains and other schemes than HTTPS do not count.
 */
export function isBoostyUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return parsed.protocol === "https:" && parsed.hostname === BOOSTY_HOST;
}
