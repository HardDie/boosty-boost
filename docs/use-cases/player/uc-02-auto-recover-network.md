# UC-02: Auto-recover after network loss

**Module:** `extension/src/player`
**Status:** Implemented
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
* **2c. Failures go on after the link refresh:** Player moves to `failoverHost`.
  * Toast: "Switched to backup server <host>".
  * The next link refresh moves back to the main server.
* **2d. Download stays slow on the main server:** Player moves to `failoverHost`.
  * Slow: 20 s of red health or waiting, 80 % of samples or more.
  * Toast: "Slow download, switched to backup server <host>".
  * At most one such switch per video per 10 minutes.
* **2e. Backup is slow too:** Player goes back to main once.
  * Then no more slow switches for this video.
* **2f. Viewer picks the server:** "Server: Main / Backup" button under the video.
  * Position and play or pause stay; the choice is for this video only.
  * After that, nothing switches by itself.
* **2g. No `failoverHost` in the post:** No button; recovery stays on the main host.

## Postconditions

* Playback resumes without a page reload, or a fatal error is shown.
