# 4. Boosty post API client

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. The player needs stream URLs for each video of a post.
2. Source: `GET https://api.boosty.to/v1/blog/{blog}/post/{postId}`.
3. Video blocks have `type: "ok_video"` and `playerUrls[] { type, url }`.
4. Many `playerUrls` entries have an empty `url`.
5. URLs are signed and expire.
   1. Expiry is a ms epoch.
   2. It sits in the `expires` query param.
   3. Some CDN paths use `/expires/<ms>/` instead.
6. `srcIp` binds URLs to the viewer's IP.
7. `failoverHost` names a second CDN host.
8. Boosty can change the payload at any time.
9. Recovery logic must react to failures without parsing strings.
10. Paid posts, checked anonymously on 2026-12-22 (roadmap step 26).
    1. The post call answers 200 with `hasAccess: false` and `data: []`.
    2. `teaser` holds a preview image and text; no video block.
    3. `contentCounters` still lists one `ok_video`.
    4. A wrong token gets the same anonymous answer, not 401.
    5. Boosty's site sends `Authorization: Bearer <accessToken>` on API calls.
    6. The token is `accessToken` in the `auth` cookie (URL-encoded JSON).
    7. On 401 the site refreshes the token, then repeats the call.

## Considered options

1. **Valibot schema plus a result union**
   1. Won.
   2. Valibot is small and already a dependency.
   3. Loose objects let unknown fields through.
   4. A typed `BoostyError` union is easy to switch on.
2. **Plain type casts**
   1. Lost.
   2. A changed payload fails late, deep in the player.
3. **Throwing exceptions**
   1. Lost.
   2. Callers lose the error type; easy to forget a `catch`.

## Decision

Use option 1.

1. Code lives in `extension/src/boosty/`.
2. `parsePostUrl` reads `{ blog, postId }` from a post page URL.
   1. Only `https://boosty.to/{blog}/posts/{uuid}`.
   2. Query and hash are ignored.
3. `fetchPost` takes an injected `fetch`.
   1. Auth header as in item 10.
   2. Optional `AbortSignal` and API base.
   3. Returns `{ ok: true, value }` or `{ ok: false, error }`.
4. `BoostyError` kinds:
   1. `network`: `fetch` rejected.
   2. `aborted`: the signal fired.
   3. `http`: non-2xx status.
   4. `invalid-payload`: not JSON, or schema failed.
   5. `video-not-found`: refreshed post lacks the video id.
   6. `no-access`: `hasAccess: false`, or 401 after the retry (item 10).
5. The schema checks only the fields we use.
   1. A broken `ok_video` block fails the whole post.
   2. Other block types pass unchecked.
6. `extractVideos` maps blocks to `VideoSource`.
   1. Empty URLs are dropped.
   2. `hls` and `dash` are picked by type.
   3. MP4 types map to heights, sorted ascending.
   4. `tiny` 144, `lowest` 240, `low` 360, `medium` 480.
   5. `high` 720, `full_hd` 1080, `quad_hd` 1440, `ultra_hd` 2160.
   6. Unknown types are ignored; the first duplicate wins.
7. URL helpers:
   1. `getExpiry` returns the ms epoch or null.
   2. `isExpired(url, now, marginMs)`; unknown expiry is not expired.
   3. `withFailoverHost` swaps the host; bad input returns the URL as is.
8. `refreshVideo` refetches the post and returns one fresh `VideoSource`.
9. Fixtures are anonymized.
   1. Documentation IPs (`192.0.2.x`) replace real ones.
   2. `sig` and tokens are fake.
   3. Comments, user and reactions are trimmed.
10. Auth for paid posts (roadmap step 26).
    1. `fetchPost` and `refreshVideo` send `Authorization: Bearer <token>`.
    2. The token comes from an injected `getAccessToken`.
    3. Default: `readAccessToken(document.cookie)`, read at each call.
    4. No token, no header: anonymous viewers stay as before.
    5. On 401 the token is read again and the call repeats once.
    6. The same token waits 1 s first (`AUTH_RETRY_DELAY_MS`), so the site can refresh it.
    7. A second 401 is `no-access`.
    8. `readAccessToken` lives in `boosty/auth.ts`; `parity` re-exports it.
    9. Only post calls get it; CDN and stats rules stay as in ADR 009.
    10. Errors keep only messages; the token never reaches them.

## Consequences

### Positive

1. Payload changes surface as `invalid-payload` at fetch time.
2. Recovery can switch on `error.kind`.
3. Tests run without network.

### Negative and risks

1. A stricter field we rely on may break on a Boosty change.
2. MP4 heights are nominal; real frame size can differ.
3. Paid posts depend on the `auth` cookie format; a change makes us anonymous.
   1. Then paid posts keep Boosty's player (ADR 008, item 15).

### Neutral

1. The DASH URL is exposed but unused by ADR 002.
