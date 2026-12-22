import * as v from "valibot";

export const REPO = "HardDie/boosty-boost";
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const RELEASES_PAGE_URL = `https://github.com/${REPO}/releases`;

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

const AssetSchema = v.object({
  name: v.string(),
  browser_download_url: v.pipe(v.string(), v.url()),
});

const ReleaseSchema = v.object({
  tag_name: v.string(),
  name: v.nullish(v.string()),
  body: v.nullish(v.string()),
  html_url: v.pipe(v.string(), v.url()),
  assets: v.array(AssetSchema),
});

export type ReleaseAsset = v.InferOutput<typeof AssetSchema>;

/** The parts of a GitHub release the extension uses. */
export interface Release {
  readonly tag: string;
  readonly name: string;
  readonly changelog: string;
  readonly htmlUrl: string;
  readonly assets: readonly ReleaseAsset[];
}

export type ReleaseResult =
  | { readonly kind: "ok"; readonly release: Release }
  | { readonly kind: "no-release" }
  | { readonly kind: "rate-limited"; readonly resetAt?: number }
  | { readonly kind: "http-error"; readonly status: number }
  | { readonly kind: "network"; readonly message: string }
  | { readonly kind: "invalid"; readonly message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRateLimited(response: Response): boolean {
  if (response.status === 429) {
    return true;
  }
  return response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
}

function rateLimitReset(response: Response): number | undefined {
  const reset = Number(response.headers.get("x-ratelimit-reset"));
  return Number.isFinite(reset) && reset > 0 ? reset * 1000 : undefined;
}

/** Fetches the latest published (non-draft, non-prerelease) release. */
export async function fetchLatestRelease(fetchFn: FetchFn): Promise<ReleaseResult> {
  let response: Response;
  try {
    response = await fetchFn(LATEST_RELEASE_URL, {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
  } catch (error) {
    return { kind: "network", message: errorMessage(error) };
  }

  if (response.status === 404) {
    return { kind: "no-release" };
  }
  if (isRateLimited(response)) {
    const resetAt = rateLimitReset(response);
    return resetAt === undefined ? { kind: "rate-limited" } : { kind: "rate-limited", resetAt };
  }
  if (!response.ok) {
    return { kind: "http-error", status: response.status };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (error) {
    return { kind: "invalid", message: `Bad JSON: ${errorMessage(error)}` };
  }

  const parsed = v.safeParse(ReleaseSchema, json);
  if (!parsed.success) {
    return { kind: "invalid", message: v.summarize(parsed.issues) };
  }
  const data = parsed.output;
  return {
    kind: "ok",
    release: {
      tag: data.tag_name,
      name: data.name ?? data.tag_name,
      changelog: data.body ?? "",
      htmlUrl: data.html_url,
      assets: data.assets,
    },
  };
}

/** Name of the Chrome zip for a version without the `v` prefix. */
export function chromeZipName(version: string): string {
  return `boosty-boost-chrome-${version}.zip`;
}

export interface PickedAssets {
  readonly zip?: ReleaseAsset;
  readonly checksum?: ReleaseAsset;
}

/** Picks the Chrome zip and its checksum (`<zip>.sha256` first, then `SHA256SUMS`). */
export function pickAssets(assets: readonly ReleaseAsset[], version: string): PickedAssets {
  const zipName = chromeZipName(version);
  const zip = assets.find((a) => a.name === zipName);
  const checksum =
    assets.find((a) => a.name === `${zipName}.sha256`) ??
    assets.find((a) => a.name === "SHA256SUMS");
  return {
    ...(zip === undefined ? {} : { zip }),
    ...(checksum === undefined ? {} : { checksum }),
  };
}
