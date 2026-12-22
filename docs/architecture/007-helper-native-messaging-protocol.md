# 7. Helper native messaging protocol

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. ADR 003 adds a Go helper for one-click updates.
2. The extension talks to it over Chrome native messaging.
3. Chrome framing rules:
   1. 4-byte length in native byte order, then UTF-8 JSON.
   2. Little-endian on all our targets.
   3. Chrome to host: at most 64 MiB per message.
   4. Host to Chrome: at most 1 MiB per message.
   5. Anything else on stdout breaks the stream.
4. Chrome starts the host with the caller origin as an argument.
   1. Windows adds `--parent-window=<handle>`.
5. The helper replaces a folder Chrome has loaded.
   1. It must never leave a broken or foreign extension behind.
6. On Windows, open files can block folder renames.

## Considered options

1. **Typed JSON messages with a protocol number**
   1. Won.
   2. Easy to validate on both sides; versioned for later changes.
2. **One response per request (`sendNativeMessage`)**
   1. Lost for `update`.
   2. No progress; a long download looks frozen.
3. **Rename-only swap**
   1. Lost as the only path.
   2. Fails on Windows when Chrome holds files open.
4. **Rename with retries, then copy with a journal**
   1. Won.
   2. Rename is atomic where it works; copy covers Windows locks.

## Decision

Use options 1 and 4; `update` streams progress on one port.

1. Framing (`internal/nativemsg`).
   1. Reject incoming messages over 64 MiB.
   2. Refuse to send messages over 1 MiB.
   3. Header and body go out in one write.
   4. Logs go to stderr only.
2. Launch (`internal/cli`).
   1. An argument starting with `chrome-extension://` means native mode.
   2. The origin must be `chrome-extension://fndjhinjijfmabehhdgnpdclnhblphhm/`.
   3. `--version` and `--check` work only outside native mode.
   4. `--check` prints the installed and latest version to stdout.
   5. `--config <path>` overrides the config path for `--check`.
3. Every message has `protocol: 1` and a `type`.
   1. Requests may carry an `id`; responses echo it.
   2. A request with another `protocol` gets `unsupported_protocol`.
   3. Requests run one at a time; the loop ends on EOF.
4. Requests and responses.

```text
ping                → pong     {version, extensionDir, installedVersion}
check               → release  {version, tag, name, notes, url, publishedAt, installedVersion}
update {version}    → progress {stage: downloading, received, total} (repeated)
                      progress {stage: verifying}
                      progress {stage: installing}
                      done     {version}
any failure         → error    {code, message}
```

5. Error codes.

| Code                   | Meaning                                         |
|------------------------|-------------------------------------------------|
| `bad_request`          | Bad JSON, bad framing or bad version string     |
| `unsupported_protocol` | `protocol` is not 1                             |
| `unknown_type`         | Unknown request `type`                          |
| `config`               | Config file missing or invalid                  |
| `extension_invalid`    | Installed `manifest.json` missing or invalid    |
| `network`              | GitHub API or download failed                   |
| `version_mismatch`     | Not the latest release, or zip has another version |
| `asset_missing`        | Release lacks the zip or `SHA256SUMS`           |
| `checksum`             | No checksum entry, or SHA-256 differs           |
| `bad_package`          | Unsafe or broken zip, or no manifest            |
| `key_mismatch`         | Manifest `key` differs from the installed one   |
| `install`              | Swap failed; old version restored               |
| `rollback_failed`      | Swap and rollback failed; see backup path       |
| `internal`             | Anything else                                   |

6. Config (`internal/config`).
   1. File: `boosty-boost-helper.config.json` next to the binary.
   2. Shape: `{"extensionDir": "...", "repo": "HardDie/boosty-boost"}`.
   3. Unknown fields are rejected.
   4. `repo` must equal `HardDie/boosty-boost` exactly.
   5. `extensionDir`: absolute, a real folder, has `manifest.json`.
   6. Without a valid config every request answers `config`.
7. GitHub (`internal/github`).
   1. `GET https://api.github.com/repos/HardDie/boosty-boost/releases/latest`.
   2. Assets: `boosty-boost-chrome-<version>.zip` and `SHA256SUMS`.
   3. `<version>` is the tag without the leading `v`.
   4. HTTPS only; hosts `github.com`, `api.github.com`, `*.githubusercontent.com`.
   5. The same check runs on every redirect; at most 10 redirects.
   6. Caps: API 4 MiB, `SHA256SUMS` 64 KiB, zip 128 MiB.
   7. Timeouts: API 30 s, download 10 min.
8. Update steps (`internal/update`).
   1. `update.version` must equal the latest release version.
   2. Download `SHA256SUMS`, then the zip to a temp file.
   3. No checksum entry or a mismatch stops the update.
   4. Extract into a sibling temp folder `.<name>.new-*`.
   5. New `manifest.json`: same `key` as installed; `version` as requested.
   6. Swap; temp files are removed on every path.
9. Safe extraction (`internal/install`).
   1. Reject absolute paths, `..`, `\`, `:` and unclean names.
   2. Reject symlinks, devices and other special files.
   3. Limits: 5000 entries, 64 MiB per file, 256 MiB total.
   4. Sizes are counted on bytes written, not on zip headers.
   5. Files are created exclusively; duplicates fail.
10. Swap (`install.Swapper`).
    1. Remove the old `<dir>.bak`; keep exactly one backup.
    2. Rename `<dir>` to `<dir>.bak`, then the staged folder to `<dir>`.
    3. Each rename: 5 attempts, backoff from 200 ms, doubling.
    4. If the second rename fails, rename the backup back.
    5. Windows only: if the first rename fails, copy instead.
    6. Copy mode: copy `<dir>` to `<dir>.bak`, copy new files over, remove stale ones.
    7. Copy mode journals each change and restores only those on failure.
    8. File system calls are injectable fields for tests.
11. Host name and registration (`helper/install/`).
    1. Host name: `com.harddie.boosty_boost`.
    2. Extension constant: `HOST_NAME` in `extension/src/update/native.ts`.
    3. Host manifest: `name`, `description`, absolute `path`, `type: stdio`.
    4. `allowed_origins`: only `chrome-extension://fndjhinjijfmabehhdgnpdclnhblphhm/`.
    5. Windows: manifest in `%LOCALAPPDATA%\BoostyBoost\`; registry key points to it.
    6. macOS and Linux: manifest in Chrome's per-user `NativeMessagingHosts` folder.
    7. Chromium gets the same manifest when its profile folder exists.
12. Installers (`install.ps1`, `install.sh`).
    1. Download the helper asset and `SHA256SUMS`; stop on a mismatch.
    2. Helper asset: `boosty-boost-helper-<os>-<arch>[.exe]`.
    3. An empty extension folder gets the verified extension zip.
    4. A folder that is not empty must already hold `manifest.json`.
    5. They write the config of item 6 next to the binary.
    6. Files are written UTF-8 without BOM.
    7. Uninstall removes registration, binary and config.
    8. The extension folder goes only with an extra switch.
13. Extension client (`extension/src/update/`).
    1. `native.ts`: one `connectNative` port per request.
    2. Status: `ping` must answer within 5 s.
    3. Chrome's "Specified native messaging host not found." means not installed.
    4. `error{code: config}` and other errors are shown with their message.
    5. `relay.ts`: the background worker runs `update`, not the popup.
    6. Closing the popup never closes the native port mid-swap.
    7. The popup gets progress over a `runtime.connect` port.
    8. After `done` the background calls `chrome.runtime.reload()`.

## Consequences

### Positive

1. The extension can show each stage and every error in plain words.
2. A bad, foreign or tampered package never reaches the folder.
3. A failed swap leaves the old version in place or in `<dir>.bak`.

### Negative and risks

1. The helper writes two siblings of the folder: the backup and the staging folder.
2. Copy mode is not atomic; a crash in the middle needs the backup.
3. Only the latest release can be installed; no downgrades.
4. The release pipeline (step 16) must use the exact asset names.

### Neutral

1. Protocol changes bump `protocol`; the extension checks it.
2. Installers (step 15) write the config and the host manifest.
3. Updates only work once a real release has these assets.
