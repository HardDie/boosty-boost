# 3. Updates via GitHub Releases and a Go helper

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. The extension is for personal use, published on GitHub Releases.
2. The user wants an "Update" button in the extension.
3. Chrome limits:
   1. Chrome blocks `.crx` files from outside the Web Store on Windows and macOS.
   2. Self-hosted `update_url` works there only on managed machines.
   3. So the personal install is an unpacked extension in developer mode.
   4. Chrome never auto-updates unpacked extensions.
4. An extension cannot write files to disk itself.
5. Unpacked extension IDs depend on the folder path by default.
6. Target OS: Windows first, macOS, Linux optional.

## Considered options

1. **Update checker plus guided update**
   1. Won, as the base mode.
   2. Daily check of the GitHub Releases API.
   3. Badge and notice; zip download; short manual steps.
2. **Local helper over native messaging**
   1. Won, as the one-click mode.
   2. Downloads the release and swaps the unpacked folder.
   3. Costs one install step and one more component.
3. **Chrome Web Store, unlisted**
   1. Lost.
   2. Real auto-updates, but fee, review delay and store policies.
4. **Helper in Go**
   1. Won.
   2. One static binary; easy cross-builds for all three OS.
5. **Helper in TypeScript (Node single executable)**
   1. Lost.
   2. Much larger binaries.

## Decision

Use options 1, 2 and 4.

1. The extension checks GitHub Releases once a day.
   1. It compares the latest tag with its own version.
   2. Popup shows version, changelog, "Update to vX.Y.Z".
2. With the helper: one click.
   1. Extension sends "update" over native messaging.
   2. Helper downloads the zip and checks its SHA-256.
   3. Helper unpacks to a temp folder, then swaps folders.
   4. Old folder is kept for rollback.
   5. Extension calls `chrome.runtime.reload()`.
3. Without the helper: guided update.
   1. Zip downloads through `chrome.downloads`.
   2. Steps: unzip over the folder, press Reload.
   3. Link to install the helper.
4. Fixed extension ID.
   1. A `key` field in the manifest pins the ID.
   2. The helper manifest lists only that ID in `allowed_origins`.
   3. Extension ID: `fndjhinjijfmabehhdgnpdclnhblphhm`.
   4. The private key stays with the maintainer, never in the repo.
5. Helper safety limits.
   1. Downloads only from `github.com/HardDie/boosty-boost` releases.
   2. Writes only inside the extension folder it was installed for.
   3. Refuses an asset whose SHA-256 does not match.
   4. Runs per user; no admin rights.
6. Native messaging registration per OS.
   1. Windows: `HKCU\Software\Google\Chrome\NativeMessagingHosts\<name>`.
   2. macOS: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`.
   3. Linux: `~/.config/google-chrome/NativeMessagingHosts/`.
7. Install scripts: `install.ps1` (Windows), `install.sh` (macOS, Linux).
8. Helper ships in the first version, next to the extension zip.
   1. Asset name: `boosty-boost-helper-<os>-<arch>`.
9. Release pipeline.
   1. Tag `vX.Y.Z` triggers GitHub Actions.
   2. Assets: extension zip, helper binaries, SHA-256 checksums.
   3. Version comes from the tag.
   4. Workflow `.github/workflows/release.yml` on tags `v*.*.*`.
   5. Tags must be plain `vX.Y.Z`; anything else fails the run.
   6. `release:version` writes the tag version into `extension/package.json`.
   7. `HELPER_VERSION` is the tag; the helper is linked with it.
   8. `release:assets` fails if the zip manifest or helper disagree with the tag.
   9. The build job runs `mise run check` before any asset is made.
   10. Asset `boosty-boost-chrome-<X.Y.Z>.zip`; manifest.json at the zip root.
   11. Assets `boosty-boost-helper-<os>-<arch>[.exe]`.
   12. Targets: windows-amd64, darwin-arm64, darwin-amd64, linux-amd64.
   13. `install.ps1` and `install.sh` from `helper/install/`, when present.
   14. `SHA256SUMS` in `sha256sum` format covers every other asset.
   15. Only the publish job gets `contents: write`; it runs `gh release create`.
   16. Notes: annotated tag message, else `--generate-notes`.
   17. `workflow_dispatch` is a dry run: build and artifact, no release.
10. Update checker cadence.
    1. Checks on install and on browser startup.
    2. Then a `chrome.alarms` alarm every 24 hours.
    3. "Check now" in the popup runs the same check.
    4. Last result is cached in `chrome.storage.local`.
    5. Badge "NEW" while an update is available.
    6. Tags must be `vX.Y.Z`; prereleases are ignored.
    7. Asset: `boosty-boost-chrome-X.Y.Z.zip`.
    8. Checksum: `<zip>.sha256`, else `SHA256SUMS`.
11. Extension permissions for updates.
    1. `alarms`: the daily check.
    2. `downloads`: the guided zip download.
    3. Host `https://api.github.com/*`: the releases API.
    4. Host `https://github.com/*`: release download URLs.
    5. Hosts `objects.githubusercontent.com`, `release-assets.githubusercontent.com`.
    6. Those are the redirect targets of release assets.
    7. Asset hosts let the extension fetch checksums later.
    8. No `tabs` permission: `tabs.create` works without it.
    9. `chrome://extensions` opens via `tabs.create`, not a link.
    10. `nativeMessaging`: the update helper.
12. Code layout.
    1. Pure logic in `extension/src/update/`.
    2. `chrome.ts` adapts `chrome.*` behind small interfaces.
    3. `HelperClient` picks helper mode or guided mode.
    4. `native.ts` talks to the helper; `relay.ts` runs updates in the background.
13. Helper protocol and install rules: [ADR 007](007-helper-native-messaging-protocol.md).
    1. Extension zip asset: `boosty-boost-chrome-<version>.zip`.
    2. Checksum asset: `SHA256SUMS`.
    3. Only the latest release is installed.
    4. The new manifest `key` must match the installed one.
    5. Backup folder: `<dir>.bak`; exactly one is kept.
14. Helper install (roadmap step 15).
    1. Native host name: `com.harddie.boosty_boost`.
    2. Windows install dir: `%LOCALAPPDATA%\BoostyBoost\`.
    3. macOS install dir: `~/Library/Application Support/BoostyBoost/`.
    4. Linux install dir: `${XDG_DATA_HOME:-~/.local/share}/boosty-boost/`.
    5. Default extension folder: `extension` inside the install dir.
    6. Details: [ADR 007](007-helper-native-messaging-protocol.md), items 11–13.

## Consequences

### Positive

1. One-click updates without the Web Store.
2. Works without the helper too, with manual steps.
3. Rollback is possible after a bad update.

### Negative and risks

1. Developer mode must stay on; Chrome may warn about it.
2. A helper bug could damage the extension folder.
   1. Mitigated by temp folder, swap and rollback.
3. The helper is a second codebase to lint, test and release.
4. The manifest `key` must never change, or the helper stops matching.

### Neutral

1. Firefox will use its own signed `.xpi` and `updates.json` later.
