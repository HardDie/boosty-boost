/** A release version: `major.minor.patch`. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

const VERSION_RE = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/**
 * Parses `v1.2.3` or `1.2.3`.
 * Prereleases (`v1.2.3-rc.1`) and build metadata are rejected: we ignore them.
 */
export function parseVersion(input: string): Version | undefined {
  const match = VERSION_RE.exec(input.trim());
  if (match === null) {
    return undefined;
  }
  const [, major, minor, patch] = match;
  return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

/** Negative when `a < b`, zero when equal, positive when `a > b`. */
export function compareVersions(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/** Formats a version without the `v` prefix. */
export function formatVersion(version: Version): string {
  return `${String(version.major)}.${String(version.minor)}.${String(version.patch)}`;
}
