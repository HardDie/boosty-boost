# CLAUDE.md

Guide for agents and contributors.
Users read [README.md](README.md).

## 1. Project

1. Boosty Boost: a browser extension for `https://boosty.to/*`.
2. It replaces Boosty's unstable video player with a stable one.
3. Chrome (Manifest V3) first; Firefox later.
4. Target OS: Windows first, macOS supported, Linux optional.
5. Repository: `github.com/HardDie/boosty-boost` (public).
6. Requirements and decisions: [docs/ideas.md](docs/ideas.md).
7. Plan of work: [docs/roadmap.md](docs/roadmap.md).

## 2. Layout (planned)

```
boosty-boost/
├── extension/          # TypeScript, WXT, pnpm
│   ├── src/
│   │   ├── entrypoints/    # content script, popup, background
│   │   ├── boosty/         # post API client
│   │   ├── page/           # player detection and mounting
│   │   ├── player/         # Shaka wrapper, recovery state machine, UI
│   │   ├── storage/        # positions and settings
│   │   └── update/         # GitHub release checker, helper client
│   └── tests/              # Vitest unit tests, Playwright e2e
├── helper/             # Go update helper (native messaging host)
│   ├── cmd/boosty-boost-helper/
│   ├── internal/
│   └── install/            # install.ps1, install.sh
├── docs/
└── .github/workflows/  # CI and release
```

1. `extension/` and `helper/` both exist.
2. Roadmap steps 2 and 3 create them.
3. `extension/` exists since roadmap step 2.
4. Unit tests sit next to the code as `*.test.ts`.
5. `helper/` exists since roadmap step 3.
6. `extension/src/popup/`: popup parts other than updates (the on/off switch).
7. `extension/src/parity/`: Boosty pings and request rules (ADR 009).
8. `extension/src/player/`: Shaka DASH player, recovery adapter, keyboard ([ADR 010](docs/architecture/010-shaka-player-dash.md)).
9. `extension/src/player/download/`: download button and quality menu (UC-09).
10. `extension/src/download/`: download messages, file names, background handler.
11. `extension/src/player/stats/`: stats line and buffer health indicator (UC-05).
12. `extension/e2e/`: Playwright e2e suite; separate from Vitest.
13. `extension/src/player/backup/`: backup video server policy and button (roadmap step 23).
14. `extension/src/shared/theme.ts`: design tokens and theme detection ([ADR 011](docs/architecture/011-visual-design-blend-with-boosty.md)).

## 3. Docs

1. `README.md`: for users; keep it short.
2. `CLAUDE.md`: for agents and contributors.
3. `docs/ideas.md`: requirements, findings, decisions.
4. `docs/roadmap.md`: ordered steps with checkboxes.
5. `docs/architecture/`: ADRs; index in `INDEX.md`.
6. `docs/use-cases/`: user-visible scenarios; index in `INDEX.md`.
7. `docs/wiki/`: package notes for developers (later).
8. Short lines and stable numbered lists in all of these.
9. Append new list items and index rows; never renumber.
10. `docs/manual-check.md`: manual check in a real Chrome on Windows.

## 4. Commands

To be filled by the scaffold steps.

### 4.1 Extension (`extension/`)

1. Install: `mise run ext:install`.
2. Dev: `mise run ext:dev` (Chrome with hot reload).
3. Lint: `mise run ext:lint` (zero warnings); format: `mise run ext:format`.
4. Typecheck: `mise run ext:typecheck`.
5. Unit tests: `mise run ext:test`; coverage: `mise run ext:test:coverage`.
6. Build: `mise run ext:build` to `.output/chrome-mv3/`; zip: `mise run ext:zip`.

7. All gates: `mise run ext:check` (typecheck, lint, format, coverage).
8. Coverage thresholds: 90% on `src/**`, entrypoints excluded.
9. Fixed extension ID: `fndjhinjijfmabehhdgnpdclnhblphhm`.
   1. Pinned by the manifest `key` in `wxt.config.ts`.
   2. The private key is never committed.
10. WXT auto-imports are off; import WXT helpers explicitly.
11. Tools come from mise; see 4.3.
12. E2E: `mise run ext:e2e` (build, then the hermetic Playwright suite).
    1. Config `extension/e2e/playwright.config.ts`; specs in `e2e/specs/`, one per area.
    2. `FakeBoosty` (`e2e/support/boosty.ts`) routes every request; nothing real is called.
    3. Hosts resolve to nothing (`--host-resolver-rules`), so browser downloads stay offline.
    4. Test video: `e2e/media/*.mp4`, committed (~1.1 MB); DASH and HLS manifests are built per request.
    5. Regenerate it: `mise run ext:e2e:media` (pins ffmpeg via mise for that task only).
    6. Browsers once: `mise run ext:e2e:browsers`.
    7. Live smoke on the real test post: `mise run ext:e2e:live`; opt-in, never in CI.
    8. Wait on conditions (`expect.poll`, locators); no fixed sleeps.
13. Icons: edit `src/assets/icon.svg`, then `mise run ext:icons`; commit `public/icon/*.png`.
14. Styles use the `--bb-*` tokens from `src/shared/theme.ts`; no raw colors for themed parts.

### 4.2 Helper (`helper/`)

1. Lint: `mise run helper:lint` (golangci-lint v2, zero issues); format: `mise run helper:format`.
2. Tests: `mise run helper:test` (`go test -race -cover`).
3. Build: `mise run helper:build` to `helper/bin/`; all OS: `mise run helper:build:all`.
4. All gates: `mise run helper:check` (lint, tests, cross-build).
5. Version: `-ldflags -X .../internal/version.version`; mise reads `HELPER_VERSION` (default `dev`).
6. `main.go` stays thin; logic lives in `internal/` packages.
7. Lint config: `helper/.golangci.yml`.
8. `HELPER_RACE=0` runs tests without `-race` (no cgo, Windows CI).
9. Packages: `nativemsg`, `config`, `github`, `install`, `update`, `host`, `cli`.
10. Native messaging protocol: [ADR 007](docs/architecture/007-helper-native-messaging-protocol.md).
11. Manual debug: `boosty-boost-helper --check [--config <path>]`.
12. Installers: `helper/install/install.ps1` (Windows), `install.sh` (macOS, Linux).
13. Lint installers: `mise run helper:lint:scripts` (shellcheck, PSScriptAnalyzer); part of `helper:check`.
14. PSScriptAnalyzer is pinned in `helper/install/lint.ps1`; settings in `PSScriptAnalyzerSettings.psd1`.
15. Installer test URLs: `BOOSTY_BOOST_API_URL`, `BOOSTY_BOOST_DOWNLOAD_URL`.
16. Native host name: `com.harddie.boosty_boost`.

### 4.3 Toolchain (mise)

1. Install mise: https://mise.jdx.dev/.
2. Run `mise install` at the repo root once.
3. `mise.toml` pins Node, pnpm, Go and golangci-lint.
4. Run everything as `mise run <task>`; list tasks with `mise tasks`.
5. `mise run check` runs the gates of every module.
6. Module tasks are namespaced: `ext:*`, `helper:*`.
7. CI (roadmap step 4) uses `jdx/mise-action` and the same tasks.
8. Do not install pnpm globally; mise provides it.
9. `mise run ci:lint` checks workflows with actionlint; part of `check`.
10. `mise.toml` also pins shellcheck and PowerShell (`pwsh`) for installer lint.

### 4.4 CI

1. Workflow: `.github/workflows/ci.yml`.
2. Runs on push to `main` and on pull requests.
3. Steps call only mise tasks; no raw tool commands.
4. Jobs: workflow lint, `extension` (Ubuntu), `helper` (Windows, macOS, Linux).
5. Artifacts: `extension-zip` and `helper-binaries`.
6. Pin every action to a full commit SHA with a version comment.
7. Windows sets `HELPER_RACE=0`; Linux and macOS keep `-race`.
8. `.gitattributes` forces LF so format checks pass on Windows.
9. Job `e2e` (Ubuntu) runs `mise run ext:e2e`; traces and screenshots upload on failure.

## 5. Engineering rules

1. TypeScript `strict` plus extra flags.
   1. `noUncheckedIndexedAccess`.
   2. `exactOptionalPropertyTypes`.
   3. `noImplicitOverride`.
2. ESLint `strictTypeChecked` and `stylisticTypeChecked`; Prettier.
3. Every module gets Vitest unit tests.
4. Recovery logic stays pure TypeScript, testable without a browser.
5. Go helper: strict `golangci-lint`, table tests, `httptest` fakes.
6. A step is done when lint, typecheck and tests pass.
7. The player follows ADR 009 request rules.
   1. Use `REQUEST_POLICY` and `shakaConfig` from `src/parity/`.
   2. Call the parity client on play, progress, pause, seek, end.
8. Player code talks to `Engine` and `MediaLike` (`src/player/types.ts`), never to Shaka.
   1. Only `src/player/shaka.ts` imports Shaka; it is excluded from coverage.
   2. Tests use the fakes in `src/player/testing.ts`.
   3. Later steps hook in through `PlayerHandle`: events and slots.

## 6. Commit rules

1. Commits and PR descriptions never contain AI attribution.
   1. No `Co-Authored-By: Claude` trailer.
   2. No "Generated with Claude Code" line.
   3. No other AI or agent mention.
2. Each roadmap step is one commit.
3. Mark the step `[x]` in `docs/roadmap.md` in the same commit.
4. Keep the roadmap checkboxes in sync with the code.
5. Conventional commit messages, for example `docs: add ADRs`.
6. A change that contradicts an ADR updates that ADR in the same commit.
7. New user-visible behavior updates its use case in the same commit.

## 7. Release

1. Do not bump versions by hand; the tag sets them.
2. Cut a release: `git tag -a vX.Y.Z -m "<notes>"`, then `git push origin vX.Y.Z`.
   1. Tags are plain semver `vX.Y.Z`; anything else fails.
   2. The tag message becomes the release notes.
   3. A lightweight tag gets generated notes.
3. Workflow: `.github/workflows/release.yml`.
   1. Job `build` runs `mise run check`, then `mise run release:assets`.
   2. Job `publish` runs `gh release create`; only it has `contents: write`.
   3. Manual run (`workflow_dispatch`) is a dry run: artifact only.
4. Local dry run: `RELEASE_TAG=v0.1.0 mise run release:assets`.
   1. Output goes to `dist/` (gitignored).
   2. It rewrites `extension/package.json`; revert it after a dry run.
5. Assets: names in [ADR 003](docs/architecture/003-updates-github-releases-helper.md), item 9.
6. Script: `extension/scripts/release.ts`, plain Node, tested by Vitest.
   1. `release:version` validates the tag and sets the package version.
   2. `release:assets` checks the zip manifest and helper versions against the tag.
