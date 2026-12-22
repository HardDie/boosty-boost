// Release tooling (roadmap step 16, ADR 003).
// Runs with plain Node (type stripping); only Node built-ins.
//
//   RELEASE_TAG=v1.2.3 node extension/scripts/release.ts version
//   RELEASE_TAG=v1.2.3 node extension/scripts/release.ts assets
//
// `version` writes X.Y.Z into extension/package.json.
// `assets` checks every built artifact against the tag and fills dist/.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inflateRawSync } from "node:zlib";

/** Helper build targets; names match `helper:build:<os>-<arch>` outputs. */
export const HELPER_TARGETS = [
  "windows-amd64",
  "darwin-arm64",
  "darwin-amd64",
  "linux-amd64",
] as const;

/** Install scripts shipped when present in `helper/install/`. */
export const INSTALL_SCRIPTS = ["install.ps1", "install.sh"] as const;

export const SUMS_NAME = "SHA256SUMS";

const TAG_RE = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** Returns X.Y.Z for a plain `vX.Y.Z` tag; throws otherwise. */
export function parseTag(tag: string | undefined): string {
  if (tag === undefined || !TAG_RE.test(tag)) {
    throw new Error(`release tag must be plain semver vX.Y.Z, got ${JSON.stringify(tag ?? "")}`);
  }
  return tag.slice(1);
}

export function extensionZipName(version: string): string {
  return `boosty-boost-chrome-${version}.zip`;
}

/** WXT's zip name: `{{name}}-{{version}}-{{browser}}.zip`. */
export function wxtZipName(version: string): string {
  return `boosty-boost-${version}-chrome.zip`;
}

export function helperAssetName(target: string): string {
  return `boosty-boost-helper-${target}${target.startsWith("windows-") ? ".exe" : ""}`;
}

/** Returns package.json text with `version` set; formatting matches Prettier. */
export function setPackageVersion(text: string, version: string): string {
  const pkg = JSON.parse(text) as Record<string, unknown>;
  pkg["version"] = version;
  return `${JSON.stringify(pkg, null, 2)}\n`;
}

export function packageVersion(text: string): unknown {
  return (JSON.parse(text) as Record<string, unknown>)["version"];
}

interface ZipEntry {
  readonly name: string;
  readonly method: number;
  readonly compressedSize: number;
  readonly localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;

/** Lists entries from the central directory (no zip64). */
export function zipEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip file");
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== CENTRAL_SIG) throw new Error("broken zip central directory");
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    entries.push({
      name: buf.toString("utf8", p + 46, p + 46 + nameLen),
      method: buf.readUInt16LE(p + 10),
      compressedSize: buf.readUInt32LE(p + 20),
      localOffset: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Returns the bytes of one stored or deflated entry. */
export function zipRead(buf: Buffer, entry: ZipEntry): Buffer {
  const p = entry.localOffset;
  if (buf.readUInt32LE(p) !== LOCAL_SIG) throw new Error(`broken zip entry ${entry.name}`);
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return data;
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`unsupported zip method ${String(entry.method)} for ${entry.name}`);
}

/** Checks the zip has manifest.json at its root with the given version. */
export function checkExtensionZip(buf: Buffer, version: string): void {
  const manifest = zipEntries(buf).find((e) => e.name === "manifest.json");
  if (manifest === undefined) throw new Error("extension zip has no manifest.json at its root");
  const got = (JSON.parse(zipRead(buf, manifest).toString("utf8")) as Record<string, unknown>)[
    "version"
  ];
  if (got !== version) {
    throw new Error(`manifest.json version ${JSON.stringify(got)} != ${version}`);
  }
}

/** Maps Node's platform and arch to a helper target, if one is built. */
export function hostTarget(platform: string, arch: string): string | undefined {
  const os = ({ win32: "windows", darwin: "darwin", linux: "linux" } as Record<string, string>)[
    platform
  ];
  const cpu = ({ x64: "amd64", arm64: "arm64" } as Record<string, string>)[arch];
  const target = `${os ?? "?"}-${cpu ?? "?"}`;
  return (HELPER_TARGETS as readonly string[]).includes(target) ? target : undefined;
}

/** Reads the version from `boosty-boost-helper --version` output. */
export function helperReportedVersion(output: string): string | undefined {
  return /^boosty-boost-helper (\S+)\s*$/m.exec(output)?.[1];
}

export function sha256(data: Buffer): string {
  return createHash("sha256").update(data).digest("hex");
}

/** `sha256sum` format, sorted by name. */
export function formatSums(files: readonly { name: string; hash: string }[]): string {
  return [...files]
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .map((f) => `${f.hash}  ${f.name}\n`)
    .join("");
}

export interface Paths {
  readonly root: string;
  readonly packageJson: string;
  readonly wxtOutput: string;
  readonly helperBin: string;
  readonly helperInstall: string;
  readonly dist: string;
}

export function repoPaths(root: string): Paths {
  return {
    root,
    packageJson: join(root, "extension", "package.json"),
    wxtOutput: join(root, "extension", ".output"),
    helperBin: join(root, "helper", "bin"),
    helperInstall: join(root, "helper", "install"),
    dist: join(root, "dist"),
  };
}

export interface Deps {
  /** Helper target this machine can run, if any. */
  readonly hostTarget: string | undefined;
  /** Returns `<file> --version` output. */
  readonly runHelper: (file: string) => string;
  readonly log: (line: string) => void;
}

export function runVersion(tag: string | undefined, paths: Paths, deps: Deps): string {
  const version = parseTag(tag);
  writeFileSync(
    paths.packageJson,
    setPackageVersion(readFileSync(paths.packageJson, "utf8"), version),
  );
  deps.log(`extension/package.json version = ${version}`);
  return version;
}

/** Verifies built artifacts against the tag and writes them to dist/. */
export function runAssets(tag: string | undefined, paths: Paths, deps: Deps): string[] {
  const version = parseTag(tag);
  const pkgVersion = packageVersion(readFileSync(paths.packageJson, "utf8"));
  if (pkgVersion !== version) {
    throw new Error(`extension/package.json version ${JSON.stringify(pkgVersion)} != ${version}`);
  }

  rmSync(paths.dist, { recursive: true, force: true });
  mkdirSync(paths.dist, { recursive: true });
  const names: string[] = [];

  const zipSrc = join(paths.wxtOutput, wxtZipName(version));
  if (!existsSync(zipSrc)) throw new Error(`missing extension zip ${zipSrc}`);
  checkExtensionZip(readFileSync(zipSrc), version);
  copyFileSync(zipSrc, join(paths.dist, extensionZipName(version)));
  names.push(extensionZipName(version));

  for (const target of HELPER_TARGETS) {
    const name = helperAssetName(target);
    const src = join(paths.helperBin, name);
    if (!existsSync(src)) throw new Error(`missing helper binary ${src}`);
    // -trimpath drops -ldflags from build info, so check the linked string.
    // The host binary also runs: its --version must print the tag.
    if (!readFileSync(src).includes(String(tag))) {
      throw new Error(`${name} is not linked with version ${String(tag)}`);
    }
    if (target === deps.hostTarget) {
      const reported = helperReportedVersion(deps.runHelper(src));
      if (reported !== tag) {
        throw new Error(`${name} --version ${JSON.stringify(reported ?? "")} != ${String(tag)}`);
      }
    }
    copyFileSync(src, join(paths.dist, name));
    names.push(name);
  }

  for (const name of INSTALL_SCRIPTS) {
    const src = join(paths.helperInstall, name);
    if (!existsSync(src)) {
      deps.log(`skip ${name}: not in helper/install/`);
      continue;
    }
    copyFileSync(src, join(paths.dist, name));
    names.push(name);
  }

  const sums = formatSums(
    names.map((name) => ({ name, hash: sha256(readFileSync(join(paths.dist, name))) })),
  );
  writeFileSync(join(paths.dist, SUMS_NAME), sums);
  names.push(SUMS_NAME);

  for (const name of names) deps.log(`dist/${name}`);
  return names;
}

export function main(argv: readonly string[], env: NodeJS.ProcessEnv, root: string): void {
  const deps: Deps = {
    hostTarget: hostTarget(process.platform, process.arch),
    runHelper: (file) => execFileSync(file, ["--version"], { encoding: "utf8" }),
    log: (line) => process.stdout.write(`${line}\n`),
  };
  const paths = repoPaths(root);
  const tag = env["RELEASE_TAG"];
  const command = argv[0];
  if (command === "version") {
    runVersion(tag, paths, deps);
  } else if (command === "assets") {
    runAssets(tag, paths, deps);
  } else {
    throw new Error("usage: release.ts version|assets (RELEASE_TAG=vX.Y.Z)");
  }
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2), process.env, resolve(import.meta.dirname, "..", ".."));
  } catch (err) {
    process.stderr.write(`release: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
