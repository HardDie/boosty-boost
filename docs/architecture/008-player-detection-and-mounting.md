# 8. Player detection and mounting

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. Boosty is a React single-page app.
2. Class names are CSS modules: `Name-scss--module_part_HASH`.
   1. The hash changes with each Boosty build.
3. DOM seen on 2026-12-22 (post page and blog feed):
   1. Post: `div[data-post-id=<uuid>]`, class `Post-scss--module_root_*`.
   2. Video block: `div#video-<ok_video block id>`, class `VideoBlock-scss--module_root_*`.
   3. Player root: `div.VideoPlayerContainer-scss--module_root_*` inside the block.
   4. Feed: the root holds only a preview and a play button until clicked.
   5. Post page: the root holds `<vk-video-player>` at once.
   6. The `<video>` sits in an open shadow root of `.shadow-root-container`.
   7. Its `src` is empty; the VK player feeds it through MSE.
   8. Feed header date is `a[href="/{blog}/posts/{uuid}"]`; on a post page it is a `span`.
4. No iframe is used.
5. More Boosty Remastered matches the same prefixes.
   1. `vk-video-player .shadow-root-container`.
   2. `div[class*=Post-scss--module_root_]`.
   3. `a[class*=CreatedAt-scss--module_headerLink_]`.
6. A content script runs in an isolated world.
   1. Its `history.pushState` wrapper does not see the site's calls.
   2. DOM events, MutationObserver and open shadow roots are shared.

## Considered options

1. **Match class prefixes and stable ids, observe the DOM**
   1. Won.
   2. Survives hash changes; `id` and `data-post-id` carry the ids we need.
2. **Hook the site's own state or network calls**
   1. Lost.
   2. Needs main-world code; breaks with any bundle change.
3. **Replace `<vk-video-player>` only**
   1. Lost.
   2. It does not exist in the feed until the viewer clicks.

## Decision

Use option 1.

1. Code lives in `extension/src/page/`.
2. Selectors (`selectors.ts`):
   1. Player: `div[class*="VideoPlayerContainer-scss--module_root_"]`.
   2. Video block: `[id^="video-"]`; the rest of the id is the video id.
   3. Post: `[data-post-id], div[class*="Post-scss--module_root_"]`.
   4. Post link: `a[href*="/posts/"]`.
   5. `_root_` skips the inner `_preview_` and `_playButton_` nodes.
3. Mapping to `{ blog, postId, videoId? }`, first match wins:
   1. A post link in the post element with the same post id.
   2. `data-post-id` plus the blog from the page URL.
   3. The page URL alone (`parsePostUrl`).
   4. Otherwise the player is skipped.
4. Detector (`detector.ts`):
   1. One `MutationObserver` on `document`: child list and a few attributes.
   2. Each scan syncs a `Map` of player element to target.
   3. An element is reported once; idempotent scans.
   4. A changed target emits removed, then found.
5. URL watcher (`url-watcher.ts`):
   1. Wraps `pushState` and `replaceState` and listens to `popstate`, `hashchange`.
   2. Listens to Navigation API `navigatesuccess` when present.
   3. Exposes `check()`; the detector calls it on every mutation.
   4. A URL change triggers a rescan.
6. Mounter (`mount.ts`, `suppress.ts`):
   1. Pauses and mutes every `<video>`, open shadow roots included.
   2. A `play` listener pauses it again.
   3. New videos: MutationObserver plus a 500 ms sweep for new shadow roots.
   4. A plain `src` is removed and kept; blob and MSE sources stay.
   5. The root gets `display: none !important` and `data-boosty-boost-hidden`.
   6. A host `div[data-boosty-boost-host]` with an open shadow root goes right after it.
   7. `restore()` removes the host and undoes every change.
7. Controller (`controller.ts`):
   1. Wires watcher, detector and mounter.
   2. Takes `useOriginalPlayer: () => boolean`; no storage import.
   3. A player the viewer switched back stays original until it leaves the DOM.
      1. Or until the viewer clicks "Use Boosty Boost player" (item 14).
   4. `stop()` restores every player.
8. The placeholder shows the video title and "Loading…" from `fetchPost`.
   1. The real player replaces it in roadmap step 7.
   2. The controller takes `renderPlayer`; the placeholder stays as its loading view.
9. The content script only passes `document`, `window` and `fetch`.
10. Lifecycle (`lifecycle.ts`) runs the controller only while `enabled` is true.
    1. It reads settings once, then follows `storage.onChanged`.
    2. A change event that arrives first wins over the initial read.
    3. Off calls `stop()`: detector, URL watcher, sweeps and hosts go; originals return.
    4. On starts a fresh controller.
    5. Toggling is synchronous and idempotent.
11. Orphan safety: a lost extension context tears everything down for good.
    1. A port named `boosty-boost-content` goes to the background.
    2. On its close, `runtime.id` tells a lost context from an idle worker stop.
    3. A 1 s poll of `runtime.id` covers the closed-port case.
    4. Every action checks the context first.
    5. WXT `ctx.onInvalidated` also calls the teardown.
    6. The port is not reopened, so the worker can sleep.
12. Chrome adapter (`chrome-runtime.ts`) guards every `chrome.*` call.
    1. An invalidated context throws; the page never sees it.
    2. It reads `runtime.lastError` on disconnect.
13. Shortcut: manifest `commands.toggle-enabled`, suggested Alt+Shift+B.
    1. The background flips `enabled`; tabs react through storage.
14. Position hand-off between players (`handoff.ts`, `return-button.ts`; UC-08 1a).
    1. "Use Boosty player" passes our `currentTime` to `onUseOriginal`.
    2. The controller seeks the first original `<video>` there, after restore.
    3. It waits for `loadedmetadata` when `readyState` is below `HAVE_METADATA`.
    4. It never calls `play()`; a seek past the duration is dropped.
    5. A restored player gets a "Use Boosty Boost player" button right after it.
    6. The button lives in its own host `div[data-boosty-boost-return]` with a shadow root.
    7. Its click pauses the original and reads `currentTime` through the open shadow root.
    8. The time counts only if finite, above 0, and `played` is not empty.
    9. Otherwise the position we handed over is used, then the saved one (ADR 006).
    10. The result goes to the renderer as `RenderOptions.startAt`.
    11. `startAt` wins over the saved position unless it is past the duration.
    12. Every mount reads the original first, so turning the extension on also continues.
    13. Every DOM and media access is guarded; a failure only drops the hand-off.
15. No access or no video keeps Boosty's player (roadmap step 26).
    1. `no-access` from the API, a missing video, or one without links.
    2. The renderer calls `RenderOptions.onKeepOriginal(reason)`.
    3. The controller restores the original at once: no error box.
    4. No "Use Boosty Boost player" button; ours cannot play it.
    5. It stays original until it leaves the DOM.
    6. The original gets `data-boosty-boost-kept="no-access"` or `"no-video"`.
    7. That attribute is the quiet log; there is no console output.
    8. Network, HTTP and payload errors still show our box.
    9. The decision comes after the mount, not before it.
    10. Reason: waiting for the API first would let the VK player start loading.

## Consequences

### Positive

1. Feed players are replaced before the VK player loads.
2. Restore is exact, so UC-08 needs no page reload.
3. Logic runs in jsdom tests with HTML fixtures.

### Negative and risks

1. A Boosty markup change breaks detection.
   1. Then the original player stays; nothing is lost.
2. On a post page the VK player may already have buffered some data.
3. The sweep timer runs every 500 ms per hidden player.
4. Players in the media gallery modal (`.pswp__item`) are not handled yet.
5. Chrome does not re-inject content scripts into open tabs.
   1. After a reload or re-enable in `chrome://extensions`, open tabs stay original.
   2. A page reload brings our players back.
6. The orphan poll runs every second per boosty.to tab; it only reads a property.
7. The hand-off seek is verified only against the e2e shim.
   1. The real VK player feeds the video through MSE.
   2. If it resets `currentTime` on its own start, the original starts elsewhere.
   3. Then drop item 14.2 and keep only the way back.
8. On the feed the VK player builds its `<video>` on click, so there is nothing to seek.
9. A kept player shows our "Loading…" box for one API round trip first.
   1. Boosty shows its player only to viewers with access, so this is rare.

### Neutral

1. Fixtures: `extension/src/page/__fixtures__/`, trimmed and without personal data.
