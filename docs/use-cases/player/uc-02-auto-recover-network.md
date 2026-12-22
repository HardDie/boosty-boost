# UC-02: Auto-recover after network loss

**Module:** `extension/src/player`
**Status:** In progress
**Actors:** Viewer, network
**Goal:** Playback continues by itself after a network problem
**Preconditions:** Video is playing in our player

## Main scenario (happy path)

1. A segment load fails.
2. Player retries with exponential backoff.
3. Overlay shows the retry and its countdown.
4. A retry succeeds; playback resumes at the same position.

## Alternative scenarios and errors

* **1a. Browser goes offline:** Retries pause; they resume on `online`.
* **1b. HTTP 403 or 410:** URLs expired; player refetches the post and resumes.
* **1c. Stall while playing:** Watchdog reloads the stream at the same position.
* **2a. Host keeps failing:** Player tries `failoverHost`.
* **2b. All retries fail:** Fatal overlay with a Retry button; position kept.
* **1d. Viewer seeks during the outage:** Recovery resumes at the seek target.

## Postconditions

* Playback resumes without a page reload, or a fatal error is shown.
