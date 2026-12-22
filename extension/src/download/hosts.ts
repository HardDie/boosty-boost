/** Domain of Boosty's video CDN (OK.ru / VK); MP4 links use its subdomains. */
export const VIDEO_CDN_DOMAIN = "okcdn.ru";

/**
 * True when `url` is an HTTPS link on a subdomain of {@link VIDEO_CDN_DOMAIN},
 * for example `https://vd549.okcdn.ru/?expires=…`.
 * Anything else (other hosts, ports, user info, schemes) is rejected.
 */
export function isVideoCdnUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === "https:" &&
    parsed.port === "" &&
    parsed.username === "" &&
    parsed.password === "" &&
    parsed.hostname.endsWith(`.${VIDEO_CDN_DOMAIN}`)
  );
}
