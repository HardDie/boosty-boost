# 10. Shaka Player with DASH

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. ADR 002 picked hls.js and the post's HLS stream.
2. The traffic capture of ADR 009 showed what the original player loads.
   1. The DASH manifest (`ct=6`), separate video and audio.
   2. Media as `?…&ct=11|12&bytes=A-B`; no `Range` header.
3. The server should see the same traffic from our player as from the original.
4. hls.js cannot play DASH.
5. Manifest facts, checked on 2026-12-22.
   1. `SegmentBase` with `indexRange` and `Initialization` per representation.
   2. `BaseURL` is a relative query: `?expires=…&ct=11&…&id=…`.
   3. 8 video and 5 audio representations; `minBufferTime` 12 s.
6. CDN facts, checked with curl on a fresh URL.
   1. `&bytes=0-894` gives `200` with exactly 895 bytes.
   2. A `Range: bytes=0-894` header gives `206` with the same bytes.
   3. Open ranges (`bytes=A-`) and ranges past the end also work.
7. Shaka sends a `Range` header for `SegmentBase` media.
8. The user wants an existing player UI, not our own.

## Considered options

1. **Shaka Player with DASH, Shaka UI**
   1. Won.
   2. Plays DASH, HLS and progressive MP4 with one API.
   3. Request filters let us move byte ranges into the query.
   4. Typed errors with category, code and HTTP status.
   5. Ships a UI with quality and speed menus, PiP and fullscreen.
2. **Keep hls.js with HLS (ADR 002)**
   1. Lost.
   2. The CDN would see TS segments instead of the original `bytes=` form.
3. **dash.js**
   1. Lost.
   2. No ready UI; we would add a second library for controls.
4. **Our own controls on top of Shaka**
   1. Lost for now.
   2. More code to test; the user asked to start with an existing UI.

## Decision

Use option 1.

1. Package: `shaka-player` 5.3.9, the compiled UI build `shaka-player.ui-es2021.js`.
2. Stream order: DASH, then HLS, then progressive MP4.
   1. The next stream is tried only before the first frame plays.
   2. Only manifest or media errors switch the stream.
   3. MP4 uses the saved quality, nearest lower; 720p for auto.
   4. `load()` gets the MIME type, so Shaka sends no probing request.
3. Request filter (`request-filter.ts`).
   1. `Range: bytes=A-B` becomes the `bytes=A-B` query param.
   2. Other params stay byte for byte; `sig` must not change.
   3. No custom headers and no cookies on CDN requests.
4. Engine options come from `shakaConfig()` in `src/parity/policy.ts`.
   1. `bufferingGoal` 60 s; `rebufferingGoal` 2 s.
   2. `manifest.dash.ignoreMinBufferTime`: start like the original, not after 12 s.
   3. `segmentPrefetchLimit` 0: no prefetch.
   4. `maxDisabledTime` 0: a failed stream is not swapped; ADR 005 decides.
   5. Media: 3 attempts; manifest: 2 attempts; 1 s base, doubling.
   6. ABR on, `restrictToElementSize`: quality capped to the player size.
5. Nothing loads before the viewer presses play.
   1. A cover shows the poster, the title and a play button.
   2. Then the manifest loads at the resume point.
6. UI: the Shaka overlay inside our shadow root.
   1. Shaka CSS goes into the shadow root.
   2. `:root` rules become `:host`; `@font-face` rules are dropped.
   3. Bar: play, volume, time, menu (quality, speed), PiP, fullscreen.
   4. Speeds: 0.25 to 4, menu values in `PLAYBACK_RATES`.
   5. Off: Shaka keys, cast, document PiP, media session, context menu.
   6. Colors and font come from our tokens ([ADR 011](011-visual-design-blend-with-boosty.md)).
7. Keyboard (`keyboard.ts`) listens on our player box only.
   1. Space and `k` play or pause; `←`/`→` 5 s; `j`/`l` 10 s.
   2. `↑`/`↓` volume; `f` fullscreen; `m` mute; `<`/`>` speed.
   3. Handled keys stop there; the page never sees them.
   4. Focused sliders keep the arrows; buttons focused by keyboard keep space.
   5. After a mouse click on a button, space still plays or pauses.
   6. Non-Latin layouts use the physical key (`shortcutKey`).
   7. Latin layouts keep the typed letter.
8. Recovery adapter (`session.ts`) for the ADR 005 machine.
   1. Shaka category 1 (network): `networkError` with HTTP status and host.
   2. Request type 0 is `manifest`, 1 is `segment`; code 1003 is `timeout`.
   3. Category 4 (manifest): fatal `networkError` of kind `manifest`.
   4. Categories 3 and 5 (media, streaming): `mediaError`.
   5. Load interruptions (7000, 7001, 7003) and text errors only log.
   6. Severity 2 (critical) means `fatal`.
   7. One error object is handled once, from the event or the rejected `load()`.
9. Machine actions in Shaka terms.
   1. `reloadSource`: `player.load(url, position)`, then play when asked.
   2. `recoverMediaError` and `swapAudioCodec`: the same reload.
   3. `skipTo`: a reload at the new position; Shaka stops streaming after a fatal error.
   4. `refreshLinks`: `refreshVideo` from the post API, then the fresh URL of the same kind.
   5. `scheduleRetry`: one timer per `timerId`; cleared on dispose.
   6. `stallTick` every second; `online` and `offline` from the window.
   7. `showError` goes to the error overlay or a toast (item 17).
10. Adapter duties of ADR 005, item 14.
    1. Pause and play events of our own reloads are not sent.
    2. Progress is held until the reload's start seek lands (1 s, or `seeked`).
    3. Each viewer `seeking` sends `seek` with the target (ADR 005, 14.6).
11. Settings (ADR 006).
    1. Volume and mute apply at mount; speed and quality after each load.
    2. A saved quality picks the same height, else the nearest lower one.
    3. That pick is not saved back; only viewer choices are.
    4. Quality events during a load are ignored; Shaka reports its ABR setup then.
    5. Writes wait 500 ms, so a dragged slider writes once.
12. Watch position (UC-06).
    1. Start: the local position, else Boosty's `timeCode`, else 0.
    2. `createPositionSaver` gets every progress; flush on pause, end, page hide, unmount.
13. Parity (ADR 009).
    1. `onResumeAt` before the first play of a resume; the first ping carries that time.
    2. `onPlay`, `onPause`, `onEnded` for viewer actions only.
    3. Seeks within 500 ms merge into one `onSeek`; jumps under 1 s are engine nudges.
    4. `flush` on page hide; `dispose` on unmount.
14. Extension points (`PlayerHandle` in `mount-player.ts`).
    1. Events: `state`, `error`, `errorCleared`, `stats` (each second), `log`.
    2. Slots: `overlay` (step 9), `stats` (step 10), `actions` (step 12).
    3. `refreshSource()` gives fresh links (step 12).
15. Code: `extension/src/player/`.
    1. `types.ts`: `Engine`, `MediaLike`, events.
    2. `shaka-engine.ts`: wraps a Shaka-like player; tested with a fake.
    3. `session.ts`: machine, settings, positions, parity.
    4. `mount-player.ts`: the page renderer; the loading view comes first.
    5. `shaka.ts`: browser glue; the only file excluded from coverage.
16. The page controller takes a `renderPlayer`; the content script passes this one.
    1. The mount's abort signal disposes the player and the engine.
    2. Quick disable (UC-14) therefore stops all media requests at once.
17. Error UI (`src/player/overlay/`, roadmap step 9, UC-04).
    1. It lives in the `overlay` slot, so it shows in fullscreen too.
    2. Overlay while a retry timer runs or after giving up; else a toast.
    3. The overlay counts down the retry and lists `formatDetails` lines.
    4. Retry calls `session.retry()`; the machine reloads at its position.
    5. Toasts hide after 6 s; at most 3 at once.
    6. Diagnostics: button or `d` in the player; `Escape` closes.
    7. It keeps the last 200 `log` entries plus every shown error.
    8. "Copy details": version, video, page, browser, state, last error, log.
    9. Query values of `sig`, `srcIp`, keys and tokens become `***`.
    10. No cookies or auth headers are read for the report.
    11. A denied clipboard shows the report in a text box to copy by hand.
    12. `mountErrorUi` returns `notify(text, level)`; other parts show toasts with it.
    13. Download messages are such toasts; `error` toasts are red.
    14. The diagnostics button is a wrench, `aria-label="Diagnostics"`.
18. Stats line and health (UC-05, roadmap step 10).
    1. Code: `src/player/stats/`; it renders into `slots.stats`.
    2. Numbers come from the `stats` event; speed is Shaka's estimate, smoothed (EWMA, alpha 0.3).
    3. Speed / bitrate: green from 1.5 (stays to 1.3); red under 1.0 (stays to 1.1).
    4. A shrinking buffer under 15 s is yellow; under 5 s it is red.
    5. With 30 s or more buffered, a ratio of 0.5 or more is yellow, not red.
    6. A worse level shows at once; a better one waits 3 samples.
    7. Each level has an icon and a word, not only a color.
    8. The `i` button and key toggle the line; the choice is saved as `showStats`.
    9. Buffered ranges on the seek bar come from Shaka's UI; it works in our shadow root.
    10. The `i` button's label says what a click does: "Show stats" or "Hide stats".
    11. Frame rate in the quality label (roadmap step 25).
        1. Comes from the active Shaka video track, rounded (59.94 → 60).
        2. Above 30 fps it joins the height: "720p60 · 1.9 Mbit/s".
        3. At 30 fps or less, or when unknown, it is left out: "720p".
        4. Boosty: 144p–480p are 30 fps, 720p–2160p are 60 fps.
19. Broken segment ranges (roadmap step 22, ADR 005 item 9.8).
    1. Source: the response filter's request context, `stream.type` and `segment` times.
    2. Per content type, the last fetched media segment waits for its append.
    3. `segmentappended` with the same type and start clears it.
    4. Shaka appends one segment per type at a time; prefetch is off (4.3).
    5. A category 3 error blames the oldest waiting segment, else the playhead.
    6. Waiting segments are forgotten on every load.
    7. `dropSegment`: the response filter returns empty data for that range.
    8. Shaka appends nothing for empty data; the hole is skipped later.
    9. `skipTo` with `seek`: a plain seek, held like a reload, not sent as a viewer seek.
20. Backup server (roadmap step 23, UC-02 2c–2g, ADR 005 item 16).
    1. Code: `src/player/backup/`; pure policy in `policy.ts`, fake clock in tests.
    2. `Engine.setHostRule({ from, to })`: the request filter moves those hosts.
    3. Only the host text changes; path and query stay byte for byte (`sig`).
    4. The rule also moves media URLs resolved from a backup manifest back to main.
    5. Slow sample: red health without 30 s buffered, buffering, or a stall reload.
    6. Samples count from the play press on, while the viewer wants playback.
    7. Pause, loading and recovery start the window over.
    8. Slow: a 20 s window with 80 % slow samples or more.
    9. Slow on main: switch to backup, reload at the spot; one try per 10 min.
    10. Slow on backup within its trial: back to main once, then auto stays off.
    11. Backup not slow for 20 s: the trial ends; it stays.
    12. Manual: "Server: Main / Backup" button in the bar, `server-button.ts`.
    13. A manual switch reloads at the spot with the same play state.
    14. While recovering or offline it only moves the host; after a give-up it retries.
    15. The choice is per video, not saved; it turns automatic switches off.
    16. Every switch: a toast and a diagnostics log line (`messages.ts`).
    17. The stats line shows "Main server" or "Backup server"; the host in its title.

## Consequences

### Positive

1. The CDN sees the original's request form.
   1. Browser check: every media request used `bytes=`; none had `Range` or cookies.
2. One engine plays every stream kind; one adapter for recovery.
3. Quality, speed, PiP and fullscreen come from a maintained UI.
4. All logic outside `shaka.ts` is unit tested with fakes.

### Negative and risks

1. The content script grows to about 1.1 MB.
2. Shaka UI class names may change between versions; pin and re-check on upgrade.
3. Shaka has no in-place media recovery; we reload at the position instead.
4. The original fetches the init segments of all qualities on play; Shaka fetches them on switch.
5. The original preloads about 1 MB before play; we load nothing until play.
6. A seek into unbuffered video during an outage sends no `timeupdate`.
   1. The machine keeps the old position; recovery reloads there.
   2. Seen in the step 9 browser check; fix in `session.ts` later.
   3. Resolved in roadmap step 21: `session.ts` sends `seek` (item 10.3).
   4. Browser check: offline and blocked CDN both resumed at the seek target.
7. A broken fragment far ahead in the buffer is blamed on the play position.
   1. Chrome fails the append with `3/3016` long before playback gets there.
   2. `mediaError.position` is `currentTime`, so skips jump good video in 6 s steps.
   3. After 10 recoveries the player gives up.
   4. Seen in the roadmap step 17 e2e suite; the spec is `test.fixme` until fixed.
   5. A broken fragment at the play position is skipped as planned.
   6. Resolved in roadmap step 22: errors name the appending segment (item 19).
   7. The e2e spec passes: playback goes on and skips only 0:20 to 0:24.
8. A bad range is skipped in every quality until the page reloads.
   1. A fragment broken in one quality only is skipped in the others too.
   2. A skip reaches its range up to 1 s early (ADR 005, 9.8.7).

### Neutral

1. ADR 002 is superseded; its CDN and URL facts still hold.
2. The ADR 005 machine changed only by the `seek` event (roadmap step 21).
   1. Roadmap step 22 added segment ranges (ADR 005, item 9.8).
