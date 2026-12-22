import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkExtensionZip,
  extensionZipName,
  formatSums,
  helperAssetName,
  helperReportedVersion,
  hostTarget,
  main,
  parseTag,
  repoPaths,
  runAssets,
  runVersion,
  setPackageVersion,
  sha256,
  wxtZipName,
  zipEntries,
  zipRead,
  type Deps,
  type Paths,
} from "./release";

/** Builds a minimal zip; method 8 deflates, 0 stores. CRC is not checked. */
function makeZip(files: readonly { name: string; data: string; method?: 0 | 8 }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const method = f.method ?? 8;
    const raw = Buffer.from(f.data);
    const body = method === 8 ? deflateRawSync(raw) : raw;
    const name = Buffer.from(f.name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

const manifest = (version: string): string => JSON.stringify({ manifest_version: 3, version });

describe("parseTag", () => {
  it.each([
    ["v0.1.0", "0.1.0"],
    ["v1.22.333", "1.22.333"],
  ])("accepts %s", (tag, want) => {
    expect(parseTag(tag)).toBe(want);
  });

  it.each([undefined, "", "0.1.0", "v1.2", "v1.2.3-rc.1", "v1.2.3+b", "v01.2.3", "vv1.2.3"])(
    "rejects %s",
    (tag) => {
      expect(() => parseTag(tag)).toThrow(/plain semver/);
    },
  );
});

describe("names", () => {
  it("builds asset names", () => {
    expect(extensionZipName("1.2.3")).toBe("boosty-boost-chrome-1.2.3.zip");
    expect(wxtZipName("1.2.3")).toBe("boosty-boost-1.2.3-chrome.zip");
    expect(helperAssetName("windows-amd64")).toBe("boosty-boost-helper-windows-amd64.exe");
    expect(helperAssetName("darwin-arm64")).toBe("boosty-boost-helper-darwin-arm64");
  });
});

describe("setPackageVersion", () => {
  it("sets the version and keeps two-space JSON", () => {
    const out = setPackageVersion('{\n  "name": "x",\n  "version": "0.1.0"\n}\n', "2.0.0");
    expect(out).toBe('{\n  "name": "x",\n  "version": "2.0.0"\n}\n');
  });
});

describe("zip", () => {
  it("reads deflated and stored entries", () => {
    const buf = makeZip([
      { name: "a.txt", data: "hello" },
      { name: "b.txt", data: "world", method: 0 },
    ]);
    const entries = zipEntries(buf);
    expect(entries.map((e) => e.name)).toEqual(["a.txt", "b.txt"]);
    expect(entries.map((e) => zipRead(buf, e).toString())).toEqual(["hello", "world"]);
  });

  it("rejects non-zip data", () => {
    expect(() => zipEntries(Buffer.alloc(40))).toThrow(/not a zip/);
  });

  it("rejects a broken central directory", () => {
    const buf = makeZip([{ name: "a", data: "x" }]);
    buf.writeUInt32LE(0, buf.length - 22 - 47);
    expect(() => zipEntries(buf)).toThrow(/central directory/);
  });

  it("rejects a broken local header and unknown methods", () => {
    const entry = { name: "a", method: 8, compressedSize: 1, localOffset: 0 };
    expect(() => zipRead(Buffer.alloc(40), entry)).toThrow(/broken zip entry/);
    const buf = makeZip([{ name: "a", data: "x", method: 0 }]);
    expect(() => zipRead(buf, { ...entry, method: 12 })).toThrow(/unsupported zip method 12/);
  });
});

describe("checkExtensionZip", () => {
  it("accepts manifest.json at the root with the version", () => {
    expect(() => {
      checkExtensionZip(makeZip([{ name: "manifest.json", data: manifest("1.2.3") }]), "1.2.3");
    }).not.toThrow();
  });

  it("rejects a nested manifest", () => {
    const buf = makeZip([{ name: "chrome-mv3/manifest.json", data: manifest("1.2.3") }]);
    expect(() => {
      checkExtensionZip(buf, "1.2.3");
    }).toThrow(/no manifest.json at its root/);
  });

  it("rejects another version", () => {
    const buf = makeZip([{ name: "manifest.json", data: manifest("1.0.0") }]);
    expect(() => {
      checkExtensionZip(buf, "1.2.3");
    }).toThrow(/"1.0.0" != 1.2.3/);
  });
});

describe("hostTarget", () => {
  it.each([
    ["win32", "x64", "windows-amd64"],
    ["darwin", "arm64", "darwin-arm64"],
    ["darwin", "x64", "darwin-amd64"],
    ["linux", "x64", "linux-amd64"],
    ["linux", "arm64", undefined],
    ["freebsd", "x64", undefined],
    ["linux", "ia32", undefined],
  ])("maps %s/%s", (platform, arch, want) => {
    expect(hostTarget(platform, arch)).toBe(want);
  });
});

describe("helperReportedVersion", () => {
  it("reads the version from --version output", () => {
    expect(helperReportedVersion("boosty-boost-helper v1.2.3\n")).toBe("v1.2.3");
    expect(helperReportedVersion("other v1.2.3\n")).toBeUndefined();
  });
});

describe("formatSums", () => {
  it("writes sorted sha256sum lines", () => {
    const sums = formatSums([
      { name: "b", hash: sha256(Buffer.from("b")) },
      { name: "a", hash: sha256(Buffer.from("")) },
      { name: "a", hash: "same-name" },
    ]);
    expect(sums.split("\n")[0]).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  a",
    );
    expect(sums.endsWith("  b\n")).toBe(true);
  });
});

describe("runVersion and runAssets", () => {
  let root: string;
  let paths: Paths;
  let logs: string[];
  let linked: string;
  let deps: Deps;

  const pkg = (version: string): string =>
    `{\n  "name": "boosty-boost",\n  "version": "${version}"\n}\n`;

  function build(version: string, opts: { install?: boolean } = {}): void {
    mkdirSync(paths.wxtOutput, { recursive: true });
    writeFileSync(
      join(paths.wxtOutput, wxtZipName(version)),
      makeZip([{ name: "manifest.json", data: manifest(version) }]),
    );
    mkdirSync(paths.helperBin, { recursive: true });
    for (const t of ["windows-amd64", "darwin-arm64", "darwin-amd64", "linux-amd64"]) {
      writeFileSync(join(paths.helperBin, helperAssetName(t)), `${t} v${version}`);
    }
    if (opts.install === true) {
      mkdirSync(paths.helperInstall, { recursive: true });
      writeFileSync(join(paths.helperInstall, "install.sh"), "#!/bin/sh\n");
      writeFileSync(join(paths.helperInstall, "install.ps1"), "# ps\n");
    }
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "release-test-"));
    paths = repoPaths(root);
    mkdirSync(join(root, "extension"), { recursive: true });
    writeFileSync(paths.packageJson, pkg("0.1.0"));
    logs = [];
    linked = "v1.2.3";
    deps = {
      hostTarget: "linux-amd64",
      runHelper: () => `boosty-boost-helper ${linked}\n`,
      log: (line) => logs.push(line),
    };
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it("sets the package version from the tag", () => {
    expect(runVersion("v1.2.3", paths, deps)).toBe("1.2.3");
    expect(readFileSync(paths.packageJson, "utf8")).toBe(pkg("1.2.3"));
  });

  it("refuses a bad tag before writing", () => {
    expect(() => runVersion("1.2.3", paths, deps)).toThrow(/plain semver/);
    expect(readFileSync(paths.packageJson, "utf8")).toBe(pkg("0.1.0"));
  });

  it("writes every asset and checksums without install scripts", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3");
    mkdirSync(paths.dist, { recursive: true });
    writeFileSync(join(paths.dist, "stale"), "x");

    const names = runAssets("v1.2.3", paths, deps);

    expect(names).toEqual([
      "boosty-boost-chrome-1.2.3.zip",
      "boosty-boost-helper-windows-amd64.exe",
      "boosty-boost-helper-darwin-arm64",
      "boosty-boost-helper-darwin-amd64",
      "boosty-boost-helper-linux-amd64",
      "SHA256SUMS",
    ]);
    expect(readdirSync(paths.dist).sort()).toEqual([...names].sort());
    const sums = readFileSync(join(paths.dist, "SHA256SUMS"), "utf8").trim().split("\n");
    expect(sums).toHaveLength(5);
    expect(sums).toContain(
      `${sha256(Buffer.from("linux-amd64 v1.2.3"))}  boosty-boost-helper-linux-amd64`,
    );
    expect(logs).toContain("skip install.sh: not in helper/install/");
  });

  it("includes install scripts when present", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3", { install: true });
    const names = runAssets("v1.2.3", paths, deps);
    expect(names).toContain("install.ps1");
    expect(names).toContain("install.sh");
    expect(readFileSync(join(paths.dist, "SHA256SUMS"), "utf8")).toMatch(/ {2}install\.sh\n/);
  });

  it("fails when package.json disagrees with the tag", () => {
    build("1.2.3");
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(/package.json version "0.1.0"/);
  });

  it("fails when the zip is missing", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(/missing extension zip/);
  });

  it("fails when a helper binary is missing", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3");
    rmSync(join(paths.helperBin, "boosty-boost-helper-darwin-amd64"));
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(/missing helper binary/);
  });

  it("fails when a helper binary lacks the tag string", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3");
    writeFileSync(join(paths.helperBin, "boosty-boost-helper-darwin-arm64"), "dev");
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(
      /darwin-arm64 is not linked with version v1.2.3/,
    );
  });

  it("fails when the host helper reports another version", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3");
    linked = "dev";
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(/--version "dev" != v1.2.3/);
    deps = { ...deps, runHelper: () => "" };
    expect(() => runAssets("v1.2.3", paths, deps)).toThrow(/--version "" != v1.2.3/);
  });

  it("skips running helpers when the host has no target", () => {
    writeFileSync(paths.packageJson, pkg("1.2.3"));
    build("1.2.3");
    const runHelper = vi.fn(() => "");
    deps = { ...deps, hostTarget: undefined, runHelper };
    expect(runAssets("v1.2.3", paths, deps)).toHaveLength(6);
    expect(runHelper).not.toHaveBeenCalled();
  });
});

describe("main", () => {
  it("rejects unknown commands and bad tags", () => {
    const root = mkdtempSync(join(tmpdir(), "release-main-"));
    try {
      expect(() => {
        main(["nope"], {}, root);
      }).toThrow(/usage/);
      expect(() => {
        main(["version"], {}, root);
      }).toThrow(/plain semver/);
      expect(() => {
        main(["assets"], { RELEASE_TAG: "v1" }, root);
      }).toThrow(/plain semver/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("dispatches version and assets", () => {
    const root = mkdtempSync(join(tmpdir(), "release-main-"));
    const write = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      mkdirSync(join(root, "extension"));
      writeFileSync(join(root, "extension", "package.json"), '{"version":"0.0.1"}');
      main(["version"], { RELEASE_TAG: "v3.0.0" }, root);
      expect(write).toHaveBeenCalledWith("extension/package.json version = 3.0.0\n");
      expect(() => {
        main(["assets"], { RELEASE_TAG: "v3.0.0" }, root);
      }).toThrow(/missing extension zip/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
