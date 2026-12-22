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
   4. `stop()` restores every player.
8. The placeholder shows the video title and "Loading…" from `fetchPost`.
   1. The real player replaces it in roadmap step 7.
9. The content script only passes `document`, `window` and `fetch`.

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

### Neutral

1. Fixtures: `extension/src/page/__fixtures__/`, trimmed and without personal data.
