# Roadmap: Boosty Boost

Source of requirements: [ideas.md](ideas.md).

Rules for every step:

1. One step is one task and one commit.
2. A step is done when lint, typecheck and tests pass.
3. A step updates its docs: ADRs, use cases, `CLAUDE.md`.
4. Mark the step `[x]` when it is done.
5. Commits carry no AI attribution lines.
6. Run order: 1, 2, 18, then 3 to 17.
   1. Step 18 (mise) was added later; it is appended to keep numbers stable.
7. Independent steps run in parallel, in waves.
   1. Wave A: 2, then 18.
   2. Wave B: 3, 5, 8, 11, 13 (separate modules).
   3. Wave C: 4, 6, 14.
   4. Wave D: 7 (needs 5, 6).
   5. Wave E: 9, 10, 12 (need 7); 15 (needs 13, 14); 16 (needs 4, 14).
   6. Wave F: 17.
   7. Step 19 runs in wave E (needs 6, 11, 13).
   8. Step 20 runs in wave C (research first); step 7 uses its results.
   9. Step 21 runs after steps 9, 10 and 12, before step 17.
   10. Steps 22, 24 and 25 run in parallel; step 23 runs after step 22.
8. Each parallel step runs in its own git worktree and branch.
   1. Every step is merged into `main` as one commit.

## Steps

1. [x] **Project docs baseline**
   1. `CLAUDE.md`: project summary, commands, layout, commit rule.
   2. `README.md`: short user guide placeholder.
   3. `docs/architecture/INDEX.md` and first ADRs.
      1. WXT + pnpm + strict TypeScript.
      2. hls.js as the playback engine, MP4 fallback.
      3. Updates through GitHub Releases and a Go native-messaging helper.
   4. `docs/use-cases/INDEX.md` with planned use cases.
2. [x] **Extension scaffold**
   1. `extension/`: pnpm, WXT, Chrome MV3.
   2. Strict `tsconfig`, ESLint `strictTypeChecked`, Prettier.
   3. Vitest with jsdom and coverage thresholds.
   4. Fixed extension ID through the manifest `key`.
   5. Empty content script on `https://boosty.to/*`.
3. [x] **Go helper scaffold**
   1. `helper/`: Go module, `cmd/boosty-boost-helper`.
   2. Strict `golangci-lint` config.
   3. A first table test.
4. [x] **CI**
   1. GitHub Actions: lint, typecheck, unit tests, build.
   2. Helper tests on Windows, macOS and Linux.
5. [x] **Boosty API client**
   1. Fetch post JSON, parse `ok_video` blocks with a runtime schema.
   2. Pick HLS, DASH and MP4 URLs; handle `failoverHost`.
   3. Refresh URLs on demand (expired or IP-bound links).
   4. Unit tests on anonymized fixtures.
6. [x] **Page detection and mounting**
   1. Find Boosty video players with a `MutationObserver`.
   2. Handle single-page navigation.
   3. Stop and hide the original player.
   4. Mount our player in a Shadow DOM.
   5. Toggle back to the original player.
7. [x] **Player core**
   1. hls.js engine; progressive MP4 fallback.
   2. UI from an existing library (choose in an ADR).
   3. Quality, speed, volume, fullscreen, PiP, keyboard shortcuts.
8. [x] **Recovery state machine**
   1. Pure TypeScript, fully unit tested.
   2. Network retries with backoff; offline and online handling.
   3. Stall watchdog; media error recovery; skip broken segments.
   4. Refresh links on HTTP 403 or 410 and resume at the same position.
9. [x] **Error overlay and diagnostics**
   1. Plain summary plus technical details.
   2. Toasts for non-fatal errors; Retry button for fatal ones.
   3. Event log with "Copy details".
10. [x] **Buffer and speed stats**
    1. Buffered ranges on the seek bar.
    2. Seconds ahead, download speed, quality and bitrate.
    3. Green, yellow, red health indicator.
11. [x] **Persistent settings**
    1. Watch position per video in `chrome.storage.local`.
    2. Speed, quality and volume remembered.
12. [x] **Download**
    1. Quality picker using MP4 links.
    2. Fresh links right before download; `chrome.downloads`.
13. [x] **Update checker and popup**
    1. Daily GitHub Releases check; badge.
    2. Popup with version, changelog, "Update" button.
    3. Guided update without the helper.
14. [x] **Go helper: update logic**
    1. Native messaging protocol.
    2. GitHub release download, SHA-256 check.
    3. Atomic folder swap with rollback.
15. [x] **Helper install and one-click update**
    1. `install.ps1` (Windows) and `install.sh` (macOS, Linux).
    2. Native messaging host registration per OS.
    3. Extension calls the helper, then `chrome.runtime.reload()`.
16. [x] **Release pipeline**
    1. Tag `vX.Y.Z` builds the extension zip and helper binaries.
    2. SHA-256 checksums attached to the release.
17. [x] **End-to-end tests and manual check**
    1. Playwright with the built extension in Chromium.
    2. Simulated network loss and expired links.
    3. Manual check on the test video.
18. [x] **Toolchain with mise**
    1. `mise.toml` at the repo root pins Node, pnpm, Go and golangci-lint.
    2. mise tasks for every run: install, dev, lint, typecheck, test, build, check.
    3. Docs and `CLAUDE.md` use `mise run <task>`, not raw commands.
    4. CI installs tools with `jdx/mise-action` and calls the same tasks.
    5. Replaces the global `npm install -g pnpm` from step 2.
19. [x] **Quick disable without page reload**
    1. Popup toggle "Enabled on boosty.to", saved in `chrome.storage.local`.
    2. Content scripts react to the change at once.
       1. Off: stop observers, remove our players, restore every original player.
       2. On: mount our players again.
    3. Optional keyboard shortcut through `chrome.commands`.
    4. Extension disabled or reloaded in `chrome://extensions`:
       1. The orphaned content script notices the lost connection.
       2. It restores the original players by itself.
    5. A new use case for the scenario.
20. [x] **Same server-side behavior as the original player**
    1. Capture the original player's network traffic on the test video.
       1. Playlists, segments, headers, query parameters.
       2. View counters, watch-time or stats pings to Boosty and the CDN.
    2. Document the traffic profile in an ADR.
    3. A module that reproduces the needed pings (views, watch progress).
    4. Request rules that match the original:
       1. Same URL forms and parameters.
       2. Similar buffer-ahead size; no parallel quality fetches.
       3. Polite retry limits, so the CDN does not see abuse.
    5. Step 7 wires the module into the player.
21. [x] **Follow-up fixes from wave E**
    1. Seek during an outage: recovery must resume at the seek target.
       1. Chrome sends no `timeupdate` when seeking into unbuffered video offline.
       2. Track the seek target in `session.ts` (ADR 010, risk 6).
    2. Download errors use the step 9 toast instead of their own message line.
22. [x] **Broken segment far ahead**
    1. Report the time range of the segment whose append failed, not `currentTime`.
    2. Retry that segment once; skip only its range if it fails again.
    3. A bad range ahead is skipped when playback reaches it.
    4. The `test.fixme` e2e spec becomes a passing test (UC-03).
23. [x] **Backup video server (`failoverHost`)**
    1. Check first that the backup host accepts URLs signed for the main host.
    2. If it does: switch media requests to it after repeated main-host failures.
    3. If it does not: record the finding in ADR 009 and stop.
    4. An e2e spec where the main host fails and the backup works (UC-02 2a).
    5. Manual "Server: Main / Backup" switch in the player (current video only).
    6. Auto switch on sustained slow download; one try per video per 10 minutes.
24. [x] **Same position when switching players**
    1. Back to our player: continue at the original player's position (UC-08 1a).
    2. To the original player: start it at our position, only if simple and robust.
25. [x] **Frame rate in the quality label**
    1. Stats line shows e.g. "720p60 · 1.9 Mbit/s".
26. [x] **Paid posts for subscribers**
    1. Post API calls send `Authorization: Bearer <token>` from the `auth` cookie, like Boosty.
       1. Read the cookie at each call; the site refreshes the token.
       2. On 401: read the cookie again and retry once.
    2. No access or no video in the post: keep Boosty's player, no error box.
    3. The token never reaches logs, diagnostics or CDN requests (ADR 009).
    4. Tests: unit, and e2e with a fake API that returns links only with the token.
27. [x] **Visual polish: blend with Boosty**
    1. Shared design tokens: colors, radius, spacing, fonts, light and dark.
    2. Follow Boosty's look: its font, rounded corners, warm orange accent.
    3. Keep our own name and icon; never look like Boosty's official player.
    4. Restyle: Shaka controls, loading box, overlay, toasts, stats, diagnostics, buttons, popup.
    5. Extension icon set (16, 32, 48, 128) and popup header.
    6. Screenshots before and after; accessible contrast in both themes.
