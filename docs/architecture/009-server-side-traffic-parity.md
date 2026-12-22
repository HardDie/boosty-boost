# 9. Server-side traffic parity

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. Boosty and the CDN should see the same kind of traffic from our player.
   1. The author's stats must stay correct.
   2. Our requests must not look like a bot or a downloader.
2. Capture, 2026-12-22, headless Chrome, not signed in.
   1. Post: `pixel_devil/posts/26c93455-…`, one 2869 s video.
   2. Play 80 s, seek once (+300 s), pause; then a second run with a quality change.
   3. No captcha and no block.
   4. Raw logs stayed on the dev machine; nothing real is committed.
3. Original player: VK's `<vk-video-player>` web component.
   1. Boosty loads it from its vendor bundle.
   2. Boosty wires its own stats to the player callbacks.
4. Media: DASH, not HLS.
   1. Manifest: the post's `dash` URL (`ct=6`), `application/dash+xml`.
   2. Stats call it `dash_sep`: separate video and audio.
   3. Media URL: `https://vdNNN.okcdn.ru/?…&type=N&ct=11|12&id=…&bytes=A-B`.
   4. `ct=11` video, `ct=12` audio; `type` is the quality index.
   5. Byte ranges go in the `bytes` query param; no `Range` header.
   6. Signed params as in ADR 004: `expires`, `srcIp`, `sig`, `ms`, `urls`.
   7. Also `pr`, `srcAg` (browser and OS, e.g. `CHROME_MAC`), `clientType`.
   8. Headers: browser defaults only; `Referer` is the post page.
   9. No cookies, no `Origin`, no `Authorization` to the CDN.
5. Media load pattern.
   1. Before play: manifest, init segments, ~1 MB of media (preload).
   2. On play: init segments (~6.6 KB) of all 8 video and 5 audio qualities.
   3. Media chunks: 1.0–1.6 MB video, ~1.09 MB audio.
   4. At most one video and one audio request at a time.
   5. Buffer ahead: about 55–65 s; a new chunk every 10–18 s.
   6. After a seek: a burst of 5–6 chunks to refill ~60 s.
   7. Quality: auto, capped to the player size (360p at 574 px wide).
   8. Quality change: sequential burst of ~9 chunks of the new quality.
   9. It never fetches media of two qualities in parallel.
6. HLS facts from ADR 002 still hold.
   1. The post's `hls` URL (`ct=8`) serves the same video as TS segments.
   2. Safari and mobile clients need HLS, so the CDN serves it normally.
7. Boosty requests caused by the player (`api.boosty.to`).
   1. Common headers: `X-App: web`, `X-From-Id`, `X-Locale`, `X-Referer: ""`.
   2. `X-From-Id` is the device UUID in local storage `_clientId`.
   3. `Authorization: Bearer` only when signed in, never on stats calls.
   4. Bundle check, 2026-12-22: the site adds it to every `api.boosty.to` call.
   5. Except token endpoints, `/stat/founder_client_info/`, stat logs, phone auth and graphite.
   6. On 401 the site refreshes the token and repeats the call.
8. Resume position: `PUT /v1/viewstat/video/{videoId}/timecode/`.
   1. Form body `time_code=<whole seconds>`.
   2. First play: at once (`0`).
   3. Passing 10 s: once, after 100 ms (`10`).
   4. While playing: every 60 s (`59`, …).
   5. Pause or seek: after 3 s; one pending save.
   6. End and unmount: at once.
   7. Skipped when the second did not change or is outside the duration.
   8. Config: `playbackPosition { defaultInterval: 60, startThreshold: 10 }`.
   9. Sent for anonymous viewers too.
9. Client stats: `POST /v1/stat/founder_client_info/`.
   1. Form body `data=<JSON>`: one object, or an array for a batch.
   2. Batched for 1 s after the first item.
   3. On page hide: `navigator.sendBeacon` with the same body.
   4. Shared fields: `app_id`, `app_version`, `from_id`, `referer`, `referer_type`.
   5. More shared fields: `action`, `user_id`, `email`, `blog_url`, `url`.
   6. Video fields: `data0` block id, `data1` OK `vid`, `data4` post id.
10. Video actions of the client stats.
    1. `VIDEO_RESUMED`: every play; `data2` last time.
    2. `VIDEO_STARTED`: first play; `data2` duration.
    3. `VIDEO_PAUSED`, `VIDEO_ENDED`: `data2` last time.
    4. `VIDEO_REWOUND`: `data2` from, `data3` to.
    5. `VIDEO_PROGRESS`: each new 10 % bucket; `data2` time, `data3` percent.
    6. Bucket: `round(time / duration * 10) * 10`.
    7. Also `VIDEO_CRASHED`, `VIDEO_START_LOADING_PLAYER`, `VIDEO_LOAD_PLAYER_ERROR`.
11. Page-level requests, not caused by the player.
    1. `POST /v1/blog/stat/post/` with `post_ids`: post view, on page load.
    2. `founder_logs`, `founder_errors`, route and timing `founder_client_info`.
    3. Yandex Metrika, Google Analytics and Tag Manager, Mail.ru (top-fwz1), DoubleClick.
    4. They keep firing; the extension does not touch them.
12. VK player telemetry: `uvapi.okcdn.ru`.
    1. `POST /uv/stat/token`: `userId`, `applicationId`, `deviceId`.
    2. The token call carries `signature` and `x-signature-timestamp` headers.
    3. `POST /uv/stat/externalLog` with `Authorization: Bearer <token>`.
    4. Body: `@vkontakte/videoplayer-statistics` items.
    5. Operations: `fb`, `ap`, `pr`, `ff`, `playing`, `wr` (every 15 s), `eb`, `pause`.
    6. Fields: session id, OK video id, `ct: dash_sep`, quality, host, bandwidth, RTT, viewport.
13. Errors and retries of the original were not observed.
    1. The capture had no network faults.
14. Backup host check, 2026-12-22 (roadmap step 23).
    1. Same public post; `failoverHost` was `vd631.okcdn.ru`, main `vd549`.
    2. The main host's signed `dash` URL, host swapped, `Origin: https://boosty.to`.
    3. Manifest: 200 on both, same bytes, `application/dash+xml`.
    4. Media `bytes=0-1023`: 200 on both, 1024 bytes, same bytes.
    5. CORS: `Access-Control-Allow-Origin: https://boosty.to` on both.
    6. So the backup accepts URLs signed for the main host.
    7. Manifest `BaseURL`s are relative; media follows the manifest host.
    8. Boosty passes `failoverHosts: [failoverHost]` to `vk-video-player`.
    9. The capture of 2 had all media on the main host; no failure, no switch.
    10. VK's own switch rules are in its player bundle; not read.

## Considered options

1. **Reproduce Boosty's first-party player requests; skip VK telemetry**
   1. Won.
   2. Timecode and `VIDEO_*` stats are what Boosty itself records.
   3. They are plain, unsigned calls the site already makes.
2. **Also reproduce `uvapi.okcdn.ru` telemetry**
   1. Lost.
   2. The token call is signed with a secret inside VK's player.
   3. Copying it means forging a third party's signed telemetry.
   4. It is quality-of-service data (bandwidth, rebuffers), not Boosty's stats.
3. **Switch the engine to DASH to match media URLs exactly**
   1. Lost for now.
   2. hls.js cannot play DASH; ADR 002 chose it.
   3. HLS from the same signed CDN is a normal client form (Safari, mobile).
   4. Shaka stays the path if the CDN starts to treat HLS on Chrome badly.
   5. Taken later: ADR 010 plays DASH with Shaka.
4. **Send nothing extra**
   1. Lost.
   2. Resume positions would stop updating on Boosty.
   3. Boosty's video stats would show no plays from our viewers.

## Decision

Use option 1.

1. Code: `extension/src/parity/`.
   1. `api.ts`: timecode PUT, stats POST and beacon, Boosty headers, `readClientId`.
   2. `timecode.ts`: `TimecodeTracker`, the timing rules of 8.
   3. `video-stats.ts`: `VideoStatsTracker`, the actions of 10.1–10.6.
   4. `stat-queue.ts`: 1 s batch, beacon flush.
   5. `client.ts`: `createParityClient(video, viewer, deps, options)`.
   6. `lifecycle.ts`: flush on hidden and `pagehide`.
   7. `policy.ts`: `REQUEST_POLICY`, `shakaConfig`.
2. Player API (roadmap step 7 calls it).
   1. `onPlay`, `onProgress(currentTime)`, `onPause`, `onSeek(from, to)`, `onEnded`.
   2. `flush` on page hide; `dispose` when the player goes away.
   3. `onPause` and `onSeek` only for viewer actions, not recovery reloads.
   4. `fetch`, `sendBeacon` and the clock are injected.
   5. `onResumeAt(time)` before the first play of a resume; it sends nothing.
3. Ping rules.
   1. Fire and forget: no retries, errors go to `onError`.
   2. Requests come from the content script, so `Origin` and `Referer` are boosty.to.
   3. `email` is always `null`; we do not read the user's email.
   4. `app_version` is the literal `unknown`, as Boosty's build sends.
   5. `Authorization` comes from an injected token getter; null when anonymous.
4. Not reproduced.
   1. `uvapi.okcdn.ru` telemetry (option 2).
   2. `VIDEO_CRASHED` and player-loading actions: they describe VK's player.
   3. Page-level stats and ad or analytics trackers: the site still sends them.
5. Request rules for the player (`REQUEST_POLICY`).
   1. Stream: HLS (ADR 002); MP4 fallback.
   2. Buffer ahead: 60 s (`maxBufferLength` = `maxMaxBufferLength` = 60).
   3. One quality at a time; `testBandwidth: false`, no prefetch.
   4. Quality capped to the player size (`capLevelToPlayerSize`).
   5. Load only after the viewer presses play (`autoStartLoad: false`).
   6. No custom headers, cookies or credentials on CDN requests.
   7. Engine retries: media 2, playlists 1; 1 s doubling to 8 s.
6. Retry budget with ADR 005.
   1. hls.js defaults retry a fragment 6 times per load.
   2. With ADR 005 (10 attempts) that is up to 77 fragment requests per spot.
   3. With `REQUEST_POLICY`: `(10 + 1) * (2 + 1) = 33`, spread over minutes.
   4. ADR 005 defaults stay; the engine caps above are required.
   5. Recommended later: count byte progress as progress in the stall watchdog.
   6. Reason: a slow but working link should not trigger 12 s reloads.
7. Shaka mapping of the request rules (ADR 010); it replaces the hls.js names in 5.
   1. Stream: DASH first, then HLS, then MP4.
   2. Buffer ahead: `streaming.bufferingGoal` 60.
   3. No prefetch: `streaming.segmentPrefetchLimit` 0.
   4. Player size cap: `abr.restrictToElementSize`.
   5. Load after play: nothing is loaded before the viewer presses play.
   6. Engine retries: `retryParameters.maxAttempts` 3 for media, 2 for the manifest.
   7. Byte ranges: `Range` becomes the `bytes=A-B` query param, as the original sends.
   8. The retry budget of 6.3 holds: 3 attempts per machine attempt.
8. Downloads (roadmap step 12, UC-09).
   1. Only on a viewer's click; never in the background.
   2. One post API call for fresh links, then one full-file MP4 request.
   3. The browser fetches the file (`chrome.downloads`); we add no Range splitting.
   4. No pings are sent for downloads.
9. Backup server (`failoverHost`, roadmap step 23).
   1. Same signed URL, host swapped; nothing else changes (14).
   2. One host at a time; never both in parallel.
   3. Automatic switches: once per outage, or once per 10 min when slow.
   4. Retry budget of 6 is unchanged; a switch adds no request of its own.
   5. Downloads (8) stay on the main host.
10. Post API calls (roadmap step 26, ADR 004 item 10).
    1. `Authorization: Bearer <token>` when signed in, as the site sends.
    2. Fresh links for refresh and downloads carry it too.
    3. One retry on 401; the site does one too.
    4. Client stats and the CDN still never get it.

## Consequences

### Positive

1. Resume positions and Boosty's video stats keep working.
2. CDN load looks like a normal viewer: ~60 s ahead, one quality.
3. Rules are constants and pure trackers; all unit tested.

### Negative and risks

1. OK/VK-side counters fed by `uvapi` telemetry will not see our plays.
   1. Whether Boosty's `viewsCounter` uses them is unknown.
   2. Check on a test post: plays with our player vs. the counter.
2. Media URL form differs (HLS TS files vs. DASH `bytes=` ranges).
   1. Resolved by ADR 010: the same DASH `bytes=` form.
3. Boosty can change endpoints or timings; re-capture when stats break.
4. We start loading on play, not on preload: fewer bytes than the original.

### Neutral

1. Paid posts and signed-in viewers were not captured; same endpoints are expected.
2. The page-level post view (`/v1/blog/stat/post/`) is unaffected by the player.
