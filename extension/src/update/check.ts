import { fetchLatestRelease, pickAssets, type FetchFn, type ReleaseResult } from "./github";
import { compareVersions, formatVersion, parseVersion } from "./semver";

export type UpdateErrorKind =
  "rate-limited" | "http-error" | "network" | "invalid" | "bad-current-version";

export interface UpdateError {
  readonly kind: UpdateErrorKind;
  readonly message: string;
}

export type UpdateCheckResult =
  | {
      readonly status: "up-to-date";
      readonly current: string;
      /** Absent when the repository has no release yet. */
      readonly latest?: string;
      readonly checkedAt: number;
    }
  | {
      readonly status: "available";
      readonly current: string;
      readonly latest: string;
      readonly changelog: string;
      readonly releaseUrl: string;
      /** Absent when the release has no Chrome zip. */
      readonly assetUrl?: string;
      readonly checksumUrl?: string;
      readonly checkedAt: number;
    }
  | {
      readonly status: "error";
      readonly current: string;
      readonly error: UpdateError;
      readonly checkedAt: number;
    };

export interface CheckDeps {
  readonly fetch: FetchFn;
  readonly now: () => number;
}

function describe(result: Exclude<ReleaseResult, { kind: "ok" | "no-release" }>): UpdateError {
  switch (result.kind) {
    case "rate-limited": {
      const when =
        result.resetAt === undefined ? "later" : `after ${new Date(result.resetAt).toISOString()}`;
      return { kind: "rate-limited", message: `GitHub API rate limit hit; retry ${when}.` };
    }
    case "http-error":
      return { kind: "http-error", message: `GitHub API answered HTTP ${String(result.status)}.` };
    case "network":
      return { kind: "network", message: `Network error: ${result.message}` };
    case "invalid":
      return { kind: "invalid", message: `Unexpected GitHub response: ${result.message}` };
  }
}

/** Compares the installed version with the latest GitHub release. */
export async function checkForUpdate(
  currentVersion: string,
  deps: CheckDeps,
): Promise<UpdateCheckResult> {
  const base = { current: currentVersion };
  const current = parseVersion(currentVersion);
  if (current === undefined) {
    return {
      ...base,
      status: "error",
      error: {
        kind: "bad-current-version",
        message: `Installed version "${currentVersion}" is not x.y.z.`,
      },
      checkedAt: deps.now(),
    };
  }

  const result = await fetchLatestRelease(deps.fetch);
  const checkedAt = deps.now();
  if (result.kind === "no-release") {
    return { ...base, status: "up-to-date", checkedAt };
  }
  if (result.kind !== "ok") {
    return { ...base, status: "error", error: describe(result), checkedAt };
  }

  const { release } = result;
  const latest = parseVersion(release.tag);
  if (latest === undefined) {
    return {
      ...base,
      status: "error",
      error: { kind: "invalid", message: `Release tag "${release.tag}" is not vX.Y.Z.` },
      checkedAt,
    };
  }
  const latestText = formatVersion(latest);
  if (compareVersions(latest, current) <= 0) {
    return { ...base, status: "up-to-date", latest: latestText, checkedAt };
  }

  const { zip, checksum } = pickAssets(release.assets, latestText);
  return {
    ...base,
    status: "available",
    latest: latestText,
    changelog: release.changelog,
    releaseUrl: release.htmlUrl,
    ...(zip === undefined ? {} : { assetUrl: zip.browser_download_url }),
    ...(checksum === undefined ? {} : { checksumUrl: checksum.browser_download_url }),
    checkedAt,
  };
}
