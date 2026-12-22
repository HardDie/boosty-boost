# 5. Playback recovery state machine

* **Status:** Accepted
* **Date:** 2026-12-22
* **Authors:** @HardDie

---

## Context

1. Boosty's player stops at random moments and never recovers.
2. ADR 002 picks hls.js and wraps it in a pure TypeScript machine.
3. Ideas 3.2, 3.3, 3.5 and 6.4 list the recovery rules.
4. The rules must be unit tested without a browser or a stream.
5. Position and play/pause must survive every recovery.

## Considered options

1. **Pure reducer with our own events and commands**
   1. Won.
   2. `transition(state, event, ctx) -> { state, actions }`.
   3. Time and randomness come in through `ctx`; fully deterministic.
   4. Engine-agnostic: an adapter maps hls.js events to our events.
2. **Logic inside hls.js event handlers**
   1. Lost.
   2. Needs a real `<video>` and MSE to test.
   3. Retry rules spread over many callbacks.
3. **A state machine library (XState)**
   1. Lost.
   2. New dependency for about 500 lines of logic.
   3. Typed discriminated unions give the same safety.

## Decision

Use option 1.

1. Code: `extension/src/player/recovery/`.
   1. `types.ts`: events, actions, state, config.
   2. `machine.ts`: `createInitialState`, `transition`.
   3. `config.ts`: defaults, `createConfig`, `backoffDelay`.
   4. `messages.ts`: English summaries, detail lines, log lines.
2. Phases.
   1. `loading`: source loads, nothing played yet.
   2. `playing`: media plays.
   3. `paused`: viewer paused, source fine.
   4. `stalled`: watchdog reloaded the source; waiting for playback.
   5. `recovering`: a step runs; `pending` says which.
   6. `offline`: retries wait for `online`.
   7. `failed`: gave up; waits for Retry or `online`.
3. `pending` while recovering.
   1. `timer`: a retry timer runs, then reload or refresh links.
   2. `links`: a link refresh runs.
   3. `source`: a reload was issued.
   4. `media`: a media step was issued.
4. Input events.
   1. `loaded{duration?}`, `playing`, `play`, `pause`, `progress{currentTime}`.
   2. `networkError{kind, fatal, httpStatus?, host?, segment?, detail?}`.
   3. `mediaError{fatal, position, segment?, detail?}`.
   4. `stallTick`, `offline`, `online`.
   5. `retryTimerFired{timerId}`, `linksRefreshed`, `linksRefreshFailed{reason?}`.
   6. `userRetry`.
   7. `seek{position}`: the viewer's seek target.
5. Output actions.
   1. `scheduleRetry{timerId, delayMs, attempt, maxAttempts}`.
   2. `reloadSource{position, autoplay}`.
   3. `recoverMediaError`, `swapAudioCodec`, `skipTo{position}`.
   4. `refreshLinks`.
   5. `showError{summary, kind, fatal, nextStep, details}`, `clearError`.
   6. `log{level, message, from, to}`; it comes first in the list.
   7. `dropSegment{segment}`: the engine never appends that range again.
   8. `skipTo{seek?}`: `seek` means the engine still streams; a seek is enough.
6. Network rules.
   1. Fatal error: attempt + 1, `scheduleRetry`, then `reloadSource`.
   2. Delay: `base * 2^(attempt-1)`, ±jitter, capped.
   3. Defaults: 1 s base, 30 s cap, ±20 %, 10 attempts.
   4. Attempt 3 refreshes links instead of reloading.
   5. Over max attempts: `failed` with a fatal overlay.
   6. Non-fatal errors only log; hls.js retries them itself.
   7. Errors while a timer or link refresh runs only log.
7. Expired links.
   1. HTTP 403 or 410, fatal or not: `refreshLinks` at once.
   2. `linksRefreshed`: `reloadSource` at the same position.
   3. `linksRefreshFailed`: backoff, then refresh again.
   4. After 2 refreshes in a row, 403 is a plain retry.
8. Stall watchdog.
   1. Active when the viewer wants playback and no timer or refresh runs.
   2. No progress for 12 s: `reloadSource` at the same position.
   3. Stalls share the attempt counter with network errors.
9. Media errors.
   1. Ladder per spot: `recoverMediaError`, `reloadSource`, `skip`.
   2. Same spot: within 1 s of the first error there.
   3. The last step repeats; the ladder is configurable.
   4. Skip target: end of the broken segment, else +6 s.
   5. A skip moves at least 0.5 s and stops at the duration.
   6. 10 recoveries without healthy play: `failed`.
   7. Playing 10 s past the spot resets the media memory.
   8. A `segment` with `contentType` is the failed append (roadmap step 22).
      1. Errors count per segment, not per spot; the ladder in 9.1 does not apply.
      2. First failure: `reloadSource` at the play position; the segment is fetched again.
      3. After `segmentRetries` (1) retries it is bad.
      4. Bad: `dropSegment`, and it is kept in `badSegments`.
      5. Bad at the play position: `skipTo` its end at once.
      6. Bad ahead: `reloadSource` at the play position; good video plays on.
      7. `progress` inside a bad range, or `badSegmentLeadSec` (1 s) before it, skips to its end.
      8. That `skipTo` has `seek` while playing or paused; else it is a reload.
      9. The 1 s lead beats Shaka's own gap jump (0.5 s threshold).
      10. A viewer seek into a bad range skips it the same way.
      11. Retry and `online` keep `badSegments`.
      12. The limit of 10 recoveries still applies.
10. Offline.
    1. `offline` drops any pending step and shows a toast.
    2. Errors while offline only mark `needsReload`.
    3. `online` reloads when something failed, else resumes the old phase.
    4. `online` resets the attempt counter.
    5. `online` in `failed` starts again.
11. Success.
    1. `playing` or real progress after a reload or media step.
    2. Resets attempts and link refreshes; sends `clearError`.
12. Retry button.
    1. `userRetry` resets every counter and reloads at the kept position.
    2. While offline it waits for `online`.
13. Position and play state.
    1. `progress` keeps `position`; reloads use the newest one.
    2. `wantsPlay` follows `play`, `pause` and `playing`.
    3. Every reload passes `autoplay: wantsPlay`.
    4. `seek` moves `position` only.
       1. It is not progress: no success, no watchdog reset.
       2. A seek during an outage has no `progress`; reloads still use the target.
14. Adapter duties (roadmap step 7).
    1. Send `pause` only for viewer pauses, not for its own reloads.
    2. Suppress `progress` until the reload seek reached `position`.
    3. Ignore a `retryTimerFired` it cannot match; the machine also checks `timerId`.
    4. Send `stallTick` about once a second.
    5. The Shaka adapter is `session.ts`; mapping in ADR 010, items 8 to 10.
    6. Send `seek` with `currentTime` on every viewer `seeking`.
    7. On a media error, send the appending segment as `segment` (ADR 010, item 19).
    8. Run `dropSegment` so the engine feeds no bytes for that range.
15. Texts.
    1. `showError.summary` comes from `messages.summarize`.
    2. Example: "Network lost, retrying in 4 s (attempt 3 of 10)".
    3. `formatDetails` gives the technical lines for the overlay.

16. Backup server around the ladder (roadmap step 23).
    1. The machine stays host-agnostic; the adapter decides.
    2. Pure policy: `src/player/backup/policy.ts`.
    3. A `scheduleRetry` with `attempt > refreshLinksAtAttempt` switches to backup.
    4. So: two reloads, a link refresh, then the backup host.
    5. The switch issues no request; the scheduled retry reloads on backup.
    6. Later failures stay on backup; no flapping.
    7. The next `linksRefreshed` goes back to main, before the machine reloads.
    8. A new load (new session) starts on main.
    9. A viewer's choice turns these switches off.

## Consequences

### Positive

1. Every transition is unit tested; coverage is 100 %.
2. The same input always gives the same output.
3. A new engine needs only a new adapter.

### Negative and risks

1. The adapter must keep its duties in 14, or recovery misfires.
2. Default timings are guesses; tune them on real failures.
3. A slow but working network may look like a stall.

### Neutral

1. `failoverHost` is not handled here.
   1. The adapter switches hosts around the ladder; see 16.
2. `swapAudioCodec` is off by default; enable it in `mediaSteps`.
