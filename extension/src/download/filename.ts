/**
 * Safe download file names (roadmap step 12).
 * Windows rules are the strictest, so they apply on every OS.
 */

/** Longest file name in UTF-8 bytes; ext4 and APFS allow 255. */
export const MAX_FILENAME_BYTES = 200;

/** Longest title part in UTF-8 bytes; leaves room for ` [2160p].mp4`. */
export const MAX_TITLE_BYTES = 180;

/** Used when the title is empty after cleaning. */
export const FALLBACK_TITLE = "video";

// Windows-forbidden characters, `~` (Chrome rejects it), control and format chars.
const ILLEGAL = /[<>:"/\\|?*~\p{Cc}\p{Cf}]/gu;
const EDGE = /^[\s.]+|[\s.]+$/gu;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/iu;

const encoder = new TextEncoder();

function utf8Length(text: string): number {
  return encoder.encode(text).length;
}

/** Cuts `text` to at most `maxBytes` UTF-8 bytes, never inside a character. */
function truncateBytes(text: string, maxBytes: number): string {
  let out = "";
  let size = 0;
  for (const char of text) {
    const next = utf8Length(char);
    if (size + next > maxBytes) {
      break;
    }
    out += char;
    size += next;
  }
  return out;
}

/**
 * Cleans one file name for Windows, macOS and Linux.
 * 1. Forbidden and control characters become spaces; runs of spaces collapse.
 * 2. Leading and trailing dots and spaces go.
 * 3. Reserved device names (`CON`, `NUL`, `COM1`, …) get a `_` prefix.
 * 4. The result fits in `maxBytes` UTF-8 bytes.
 * The result may be empty. Cleaning twice changes nothing.
 */
export function sanitizeFilename(name: string, maxBytes = MAX_FILENAME_BYTES): string {
  let out = name.replace(ILLEGAL, " ").replace(/\s+/gu, " ").replace(EDGE, "");
  if (RESERVED.test(out)) {
    out = `_${out}`;
  }
  return truncateBytes(out, maxBytes).replace(EDGE, "");
}

/** `<title> [<quality>].mp4`, for example `My stream [720p].mp4`. */
export function downloadFilename(title: string, quality: string): string {
  const stem = sanitizeFilename(title, MAX_TITLE_BYTES);
  return sanitizeFilename(`${stem === "" ? FALLBACK_TITLE : stem} [${quality}].mp4`);
}

/** True for a name {@link sanitizeFilename} keeps as is that ends in `.mp4`. */
export function isSafeMp4Filename(name: string): boolean {
  return name !== "" && sanitizeFilename(name) === name && name.toLowerCase().endsWith(".mp4");
}
