# Ideas: Boosty Boost

Status: draft, collecting ideas. Date: 2026-12-22.

## 1. Problem

1. Boosty's built-in video player is unstable.
2. It sometimes crashes and cannot recover.
3. The only fix today is reloading the page, which loses the position.

## 2. Goal

1. A browser extension that replaces Boosty's video player with a stable one.
2. Chrome first (Manifest V3).
3. Firefox optional, from the same codebase.
4. Reuse existing open-source players and engines; do not write a video engine.
5. Target OS: Windows first; macOS supported; Linux optional.
6. Repository: https://github.com/HardDie/boosty-boost (public).

## 3. Requirements

### 3.1 Stability

1. Playback never needs a page reload to recover.
2. Errors are handled inside the player and retried.

### 3.2 Auto-recovery from network loss

1. Retry failed segment loads with exponential backoff.
2. Pause retries while `navigator.onLine` is false; resume on the `online` event.
3. A stall watchdog: if `currentTime` stops moving while playing, reload the stream at the same position.
4. Refresh expired or IP-bound stream URLs (see 4.3) and resume where playback stopped.

### 3.3 Bad frames and decode errors

1. On a media decode error, call the engine's media recovery (hls.js `recoverMediaError`).
2. If the error repeats at the same spot, skip past the broken segment.
3. Jump over small buffer gaps instead of stalling.
4. Limit: the browser decoder decides whether a broken frame shows partially.
   1. A web player cannot draw half-decoded frames itself.
   2. What we can do is avoid freezing and skip the broken segment.

### 3.4 UX

1. Save the watch position per video; resume on the next visit.
2. Playback speed control (for example 0.5x–3x), remembered between videos.
3. Quality selection: Auto plus every rendition (144p–2160p).
4. Remember the last chosen quality.
5. Keyboard shortcuts: space, arrows, `f`, `m`, `<` and `>` for speed.
6. Fullscreen and picture-in-picture.
7. Volume remembered between videos.
8. A toggle to switch back to the original Boosty player.
9. Download button with a quality choice (see 3.7).

### 3.5 Visible error details

1. The original player stops at a random moment and shows an error screen with no explanation.
2. Our player always says what happened, in plain words, plus technical details.
3. Error overlay shows:
   1. A short summary, for example "Network lost, retrying in 4 s (attempt 3 of 10)".
   2. Error kind: network, media decode, expired link, manifest, unknown.
   3. HTTP status and CDN host, when relevant.
   4. Segment number and video position where it failed.
   5. What the player does next: retry, refresh links, skip segment, give up.
4. Non-fatal errors show as a small toast; playback continues.
5. Fatal errors keep the overlay with a "Retry" button and the position kept.
6. A diagnostics panel lists the recent events with timestamps.
7. A "Copy details" button copies the log as text for bug reports.

### 3.6 Buffer and download speed

1. The seek bar shows buffered ranges, not only the current position.
2. A small stats line shows:
   1. Seconds buffered ahead.
   2. Current download speed.
   3. Current quality and its bitrate.
3. A health indicator compares download speed with the video bitrate:
   1. Green: downloads faster than playback; safe to watch.
   2. Yellow: close to the bitrate; may stall.
   3. Red: slower than playback; suggest a lower quality or pausing to buffer.
4. Source of numbers: hls.js bandwidth estimate and fragment load stats.
5. The stats line can be hidden in settings.

### 3.7 Download

1. Uses the direct MP4 links from the post data (144p–2160p).
2. Saves through the `chrome.downloads` API, file named after the post title.
3. Links expire and are IP-bound, so fresh links are fetched right before the download.

## 4. Findings: how Boosty serves video

Checked on the test post on 2026-12-22 without signing in:
https://boosty.to/pixel_devil/posts/26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9

### 4.1 Post API

1. `GET https://api.boosty.to/v1/blog/{blog}/post/{postId}` returns post JSON.
2. A video is a `data[]` block with `type: "ok_video"`.
3. Useful fields: `id`, `vid`, `duration`, `width`, `height`, `preview`, `timeCode`, `failoverHost`.
4. `playerUrls[]` is a list of `{ type, url }`.
5. Filled types for this post:
   1. `hls`: HLS master playlist.
   2. `dash`: on-demand DASH manifest.
   3. Progressive MP4: `tiny`, `lowest`, `low`, `medium`, `high`, `full_hd`, `quad_hd`, `ultra_hd`.
6. Empty types: `live_*`, `ondemand_*`, `dash_uni`, `url`.
7. Video is hosted on the OK.ru / VK CDN (`*.okcdn.ru`).

### 4.2 Stream formats

1. HLS master has 8 variants, 256x144 up to 3840x2160, 30 and 60 fps.
2. HLS media playlists: MPEG-TS segments, about 6 s each, VOD.
3. DASH: separate video and audio adaptation sets, `SegmentBase` with byte ranges.
4. Codecs: H.264 (`avc1`) video, AAC (`mp4a.40.2`) audio.
5. Progressive MP4 supports HTTP `Range` requests.

### 4.3 URL constraints

1. URLs are signed: `expires`, `sig`, `srcIp`.
2. `expires` was about 31 hours ahead on this post.
3. `srcIp` binds the URL to the viewer's IP.
   1. A VPN or network switch can break the URLs.
   2. Recovery: refetch the post API to get fresh URLs.
4. `failoverHost` gives a second CDN host to try.

### 4.4 CORS

1. The CDN answers with `Access-Control-Allow-Origin: https://boosty.to`.
2. `Range` is an allowed request header.
3. So a player running in the page (content script) can fetch the streams directly.
4. No background proxy is needed for the media.

### 4.5 Paid posts (not yet verified)

1. Paid posts most likely need the user's access token on the API call.
2. The Boosty site keeps the token in a cookie and sends `Authorization: Bearer`.
3. Option A: read the video data the site already loaded (page state or intercepted response).
4. Option B: call the API with the user's token.
5. Needs a check on a post the user has paid for.

## 5. Existing solutions

1. **More Boosty Remastered** (Chrome Web Store, 30K users, v1.5.1, July 2026).
   1. Source: github.com/IvanSavoskin/more-boosty-remaster.
   2. Has quality forcing, PiP, download, resume position, widescreen.
   3. It tweaks Boosty's own player, so the crashes stay.
   4. No speed control or error recovery is listed.
   5. Useful as a reference for finding the player on the page.
2. **More Boosty** (older extension): discontinued.
3. **Boosty Downloader** (Firefox) and **boosty-dl** (GitHub): download only.
4. **FastStream** (Chrome and Firefox, open source).
   1. A generic player that replaces videos on any site.
   2. Not Boosty-aware: it cannot refresh expired Boosty URLs.
   3. Worth studying for its recovery and buffering ideas.
5. No existing extension replaces the Boosty player with a stable one.
   1. So we build our own extension on top of existing player libraries.

## 6. Proposed approach

### 6.1 How the extension works

1. A content script runs on `https://boosty.to/*`.
2. It watches the page (Boosty is a single-page app) with a `MutationObserver`.
3. For each Boosty video player found:
   1. Get the post ID from the URL or the post element.
   2. Get the `ok_video` data (API call or the site's own data).
   3. Hide or remove the original player and stop it from loading.
   4. Mount our player in its place, in a Shadow DOM so site CSS cannot break it.
4. Settings and watch positions go in `chrome.storage.local`.

### 6.2 Player engine (recommendation, to confirm with a spike)

1. **hls.js** as the engine. Recommended.
   1. HLS is Boosty's main format and covers every quality.
   2. Fine-grained error events and retry settings.
   3. Built-in `recoverMediaError`, gap jumping, stall nudging.
2. **Shaka Player**: strong alternative.
   1. Plays HLS and DASH.
   2. Good retry logic; larger bundle.
3. **Progressive MP4 fallback**.
   1. Plain `<video src>` with a direct quality URL.
   2. Used if MSE fails or the HLS URL is missing.

### 6.3 Player UI (pick one)

1. **Vidstack** or **media-chrome**: modern, accessible controls that work with hls.js.
2. **Plyr**: simple and well known; less active development.
3. Own minimal UI: full control, more code to test.

### 6.4 Recovery state machine

1. States: `loading`, `playing`, `stalled`, `recovering`, `offline`, `failed`.
2. Network error: retry with backoff, then refresh URLs from the API.
3. Media error: `recoverMediaError`, then reload the source, then skip the segment.
4. HTTP 403 or 410 on media: URLs expired; refetch the post and resume.
5. All recovery keeps the current position and the play/pause state.
6. Keep this logic as pure TypeScript so unit tests cover it without a browser.

## 7. Engineering

1. Language: TypeScript with `strict` and extra flags.
   1. `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
2. Extension framework: **WXT** (recommended).
   1. One codebase builds Chrome MV3 and Firefox.
   2. Vite-based, with hot reload for development.
   3. Alternative: plain Vite with `@crxjs/vite-plugin`.
3. Linting: ESLint flat config with `typescript-eslint` `strictTypeChecked` and `stylisticTypeChecked`.
4. Formatting: Prettier.
5. Unit tests: Vitest with jsdom.
   1. Coverage thresholds enforced in CI.
   2. Tests for API parsing, the recovery state machine, storage, DOM detection.
6. End-to-end tests: Playwright with the built extension loaded in Chromium.
   1. Network loss is simulated with offline mode and blocked routes.
7. API responses checked at runtime with a schema library (for example Zod or Valibot).
8. CI: GitHub Actions runs lint, typecheck, unit tests, build.

## 8. Decisions (answered 2026-12-22)

1. Paid posts: out of scope for now; the user has a subscription for later tests.
2. Scope: recorded video only; no audio posts, no live streams.
3. Player UI: start with an existing library; revisit later.
4. Watch positions: `chrome.storage.local`, this device only.
5. Download button: yes (see 3.7).
6. Embeds on other sites: not asked yet; assume boosty.to only.
7. Language: English only.
8. Distribution: personal use; GitHub repository with GitHub Releases.
9. Package manager: pnpm.
   1. Strict `node_modules`: code cannot import packages it does not declare.
   2. Fast installs, good WXT support.
   3. Install once with `npm install -g pnpm` (Node 26 no longer ships corepack).
10. Observed failure: playback stops at a random moment with an unexplained error screen.
11. Browsers: Chrome only first; Firefox later.
12. Sites: boosty.to only; no embeds on other sites.
13. Repository: public, `github.com/HardDie/boosty-boost`.
14. Updates: an update button in the extension (see 9.4).
15. OS: Windows first, macOS supported, Linux optional.
16. Update helper language: Go.
17. The helper ships in the first version, together with the player.

## 9. Updates from GitHub Releases

### 9.1 Browser limits

1. Chrome on macOS and Windows blocks installing `.crx` files from outside the Chrome Web Store.
   1. Self-hosted auto-update (`update_url`) works there only on managed machines (MDM or domain).
   2. So a personal Chrome install is an unpacked extension in developer mode.
   3. Chrome never auto-updates unpacked extensions.
2. Firefox supports self-hosted updates.
   1. The `.xpi` is signed by Mozilla as an "unlisted" add-on (free, automatic review).
   2. The manifest's `update_url` points to an `updates.json` on GitHub.
   3. Firefox then updates by itself.
3. The Chrome Web Store with an "unlisted" listing also gives real auto-updates.
   1. One-time $5 developer fee, and every version is reviewed.

### 9.2 Options for Chrome

1. **Update checker plus notification.** Recommended to start.
   1. The extension checks the GitHub Releases API once a day.
   2. It compares the latest tag with its own version.
   3. A new version shows a badge and a notice with the changelog and download link.
   4. The user unzips over the old folder and clicks "Reload", or uses option 2.
2. **Local update helper.** Optional, full automation.
   1. A small local program registered as a Chrome native messaging host.
   2. On a new release it downloads the zip and replaces the unpacked folder.
   3. The extension then calls `chrome.runtime.reload()`.
   4. Costs: one-time install step and one more component to maintain.
3. **Chrome Web Store, unlisted.**
   1. Real auto-updates, no helper.
   2. Costs: fee, review delay, store policies.

### 9.3 Release pipeline

1. A git tag `vX.Y.Z` triggers GitHub Actions.
2. CI runs lint, typecheck, tests, then builds both browsers.
3. Release assets:
   1. `boosty-player-chrome-X.Y.Z.zip`.
   2. Signed `boosty-player-firefox-X.Y.Z.xpi` (via `web-ext sign`).
   3. `updates.json` for Firefox.
4. The version in `package.json` and the manifest comes from the tag.

### 9.4 Update button in the extension

1. The popup and the player settings show the installed version.
2. When a newer GitHub release exists, they show "Update to vX.Y.Z" with the changelog.
3. The extension cannot write files to disk, so the button works in two modes.
4. **With the helper installed:** one click.
   1. The extension sends "update" to the helper over native messaging.
   2. The helper downloads the release zip and checks its SHA-256 against the release.
   3. It unpacks into a temp folder, then swaps it with the extension folder.
   4. The old folder is kept for a rollback.
   5. The extension calls `chrome.runtime.reload()` and runs the new version.
5. **Without the helper:** guided update.
   1. The button downloads the zip with `chrome.downloads`.
   2. It shows short steps: unzip over the folder, press Reload on `chrome://extensions`.
   3. It offers a link to install the helper.

### 9.5 Update helper

1. A small command-line program, one binary per OS.
2. It only downloads assets from `github.com/HardDie/boosty-boost` releases.
3. It only writes inside the extension folder it was installed for.
4. Native messaging registration per OS:
   1. Windows: registry key `HKCU\Software\Google\Chrome\NativeMessagingHosts\<name>`.
   2. macOS: `~/Library/Application Support/Google/Chrome/NativeMessagingHosts/`.
   3. Linux: `~/.config/google-chrome/NativeMessagingHosts/`.
5. Install scripts: `install.ps1` for Windows, `install.sh` for macOS and Linux.
   1. No admin rights needed; everything is per user.
6. The extension needs a fixed ID.
   1. An unpacked extension's ID normally depends on its folder path.
   2. A `key` field in the manifest pins the ID.
   3. The helper's manifest allows only that ID in `allowed_origins`.
7. Language options:
   1. Go: one static binary, easy cross-builds for all three OS. Recommended.
   2. TypeScript with Node's single executable apps: one language, but much larger binaries.
8. Released as assets next to the extension zip: `boosty-boost-helper-<os>-<arch>`.

### 9.6 Windows notes

1. Developer mode must stay on in `chrome://extensions` for the unpacked extension.
2. Chrome may show a warning about developer-mode extensions; this is expected.
3. Install docs and scripts are written for Windows first.

## 10. Repository layout (proposal)

```
boosty-boost/
├── extension/          # TypeScript, WXT, pnpm
│   ├── src/
│   │   ├── entrypoints/    # content script, popup, background
│   │   ├── boosty/         # post API client, page detection
│   │   ├── player/         # hls.js wrapper, recovery state machine, UI
│   │   ├── storage/        # positions and settings
│   │   └── update/         # GitHub release checker, helper client
│   └── tests/              # Vitest unit tests, Playwright e2e
├── helper/             # Go update helper
│   ├── cmd/boosty-boost-helper/
│   ├── internal/           # native messaging, GitHub client, installer
│   └── install/            # install.ps1, install.sh
├── docs/
└── .github/workflows/  # CI and release
```

1. Go helper linting: `golangci-lint` with a strict config.
2. Go helper tests: `go test` with table tests; GitHub calls faked with `httptest`.
3. CI runs the helper tests on Windows, macOS and Linux runners.

## 11. Open questions

1. None right now.
2. Next step: scaffold the repository and write the first ADRs.
