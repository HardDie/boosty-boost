/**
 * Masks secrets before diagnostics leave the player (ideas 3.5).
 * Query values of signatures, tokens and client IPs become `***`.
 */

const SECRET_PARAMS = new Set(["sig", "signature", "srcip", "auth", "authorization", "key", "sid"]);

/** True for query names whose values must not be copied. */
export function isSecretParam(name: string): boolean {
  const lower = name.toLowerCase();
  return SECRET_PARAMS.has(lower) || lower.includes("token");
}

const QUERY_PARAM = /([?&])([^=&\s#"'<>?]+)=([^&\s#"'<>]*)/g;
const BEARER = /\bBearer\s+[^\s"']+/gi;
/** `Authorization: x`, `"authorization":"x"`; a `Bearer` value is left to {@link BEARER}. */
const AUTH_HEADER = /\b(authorization)(["']?\s*[:=]\s*["']?)(?!Bearer\s)([^\s"',;}&]+)/gi;

/** Masks secret query values, bearer tokens and `Authorization` values anywhere in `text`. */
export function maskText(text: string): string {
  return text
    .replace(QUERY_PARAM, (match, sep: string, name: string) =>
      isSecretParam(name) ? `${sep}${name}=***` : match,
    )
    .replace(BEARER, "Bearer ***")
    .replace(AUTH_HEADER, (_match, name: string, sep: string) => `${name}${sep}***`);
}
