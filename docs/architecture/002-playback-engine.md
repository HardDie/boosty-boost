# 2. Playback engine

* **Status:** Superseded by [010](010-shaka-player-dash.md)
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. Boosty's own player crashes and cannot recover.
2. We reuse an existing engine; we do not write one.
3. Facts from the test post, checked on 2026-12-22:
   1. Post API: `GET https://api.boosty.to/v1/blog/{blog}/post/{postId}`.
   2. Video block: `type: "ok_video"` with `playerUrls[]`.
   3. Filled URL types: `hls`, `dash`, and progressive MP4 per quality.
   4. Video is served from the OK.ru / VK CDN (`*.okcdn.ru`).
4. HLS facts:
   1. Master playlist with 8 variants, 144p to 2160p, 30 and 60 fps.
   2. MPEG-TS segments, about 6 s each, VOD.
   3. Codecs: H.264 (`avc1`) and AAC (`mp4a.40.2`).
5. DASH facts:
   1. Separate video and audio sets.
   2. `SegmentBase` with byte ranges.
6. MP4 facts:
   1. One direct URL per quality.
   2. HTTP `Range` requests work.
7. URL facts:
   1. Signed with `expires`, `sig`, `srcIp`.
   2. `expires` was about 31 hours ahead.
   3. `srcIp` binds the URL to the viewer's IP.
   4. `failoverHost` gives a second CDN host.
8. CORS facts:
   1. CDN sends `Access-Control-Allow-Origin: https://boosty.to`.
   2. `Range` is an allowed request header.
   3. A content script can fetch the streams directly.
   4. No background proxy is needed for media.

## Considered options

1. **hls.js**
   1. Won.
   2. HLS is Boosty's main format and covers every quality.
   3. Fine-grained error events and retry settings.
   4. Built-in `recoverMediaError`, gap jumping, stall nudging.
   5. Plays MPEG-TS segments through MSE.
2. **Shaka Player**
   1. Lost.
   2. Plays HLS and DASH; good retry logic.
   3. Larger bundle.
   4. DASH gives us nothing HLS does not.
3. **Progressive MP4 only**
   1. Lost as the main engine.
   2. No adaptive quality; weak control over errors.
   3. Kept as a fallback.

## Decision

Use option 1, with option 3 as fallback.

1. hls.js plays the `hls` master playlist.
2. Plain `<video src>` with an MP4 URL is the fallback.
   1. Used when MSE fails.
   2. Used when the `hls` URL is missing.
3. The player runs in the content script on `boosty.to`.
4. Expired or IP-bound URLs are refreshed from the post API.
5. `failoverHost` is tried before giving up on a host.
6. Recovery logic wraps hls.js in a pure TypeScript state machine.

## Consequences

### Positive

1. One engine covers every quality and gives detailed errors.
2. No proxy; media goes straight from the CDN to the page.
3. Recovery is testable without a real stream.

### Negative and risks

1. Boosty may change formats or CORS rules.
2. A VPN or network switch breaks URLs until they are refreshed.
3. The browser decoder decides how broken frames look.
   1. We can only skip broken segments, not repair frames.

### Neutral

1. Shaka stays an option if DASH becomes the only format.
