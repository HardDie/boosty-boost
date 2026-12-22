/** Text of the stats line (UC-05). */

/** Shown for a number that is not known yet. */
export const UNKNOWN_TEXT = "—";

/** Bits per second in human units: "850 kbit/s", "4.2 Mbit/s". */
export function formatBitrate(bitsPerSecond: number): string {
  if (!Number.isFinite(bitsPerSecond) || bitsPerSecond <= 0) {
    return UNKNOWN_TEXT;
  }
  if (bitsPerSecond < 1e6) {
    return `${String(Math.max(1, Math.round(bitsPerSecond / 1e3)))} kbit/s`;
  }
  return `${(bitsPerSecond / 1e6).toFixed(1)} Mbit/s`;
}

/** Seconds ahead: one decimal under 10 s, whole seconds above. */
export function formatSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return "0 s";
  }
  return seconds < 10 ? `${seconds.toFixed(1)} s` : `${String(Math.round(seconds))} s`;
}

/** Frame rates up to this are not shown in the label (YouTube-style). */
export const PLAIN_FRAME_RATE = 30;

/**
 * Quality and its bitrate: "720p · 1.9 Mbit/s".
 * A frame rate above {@link PLAIN_FRAME_RATE} joins the height: "720p60 · 1.9 Mbit/s".
 */
export function formatQuality(height: number, bitsPerSecond: number, frameRate?: number): string {
  const bitrate = formatBitrate(bitsPerSecond);
  if (!Number.isFinite(height) || height <= 0) {
    return bitrate;
  }
  const fps =
    frameRate !== undefined && Number.isFinite(frameRate) && frameRate > PLAIN_FRAME_RATE
      ? String(Math.round(frameRate))
      : "";
  return `${String(Math.round(height))}p${fps} · ${bitrate}`;
}
