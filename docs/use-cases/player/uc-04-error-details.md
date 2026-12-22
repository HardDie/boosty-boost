# UC-04: See error details

**Module:** `extension/src/player`
**Status:** Planned
**Actors:** Viewer
**Goal:** The viewer knows what went wrong and what happens next
**Preconditions:** Video is open in our player

## Main scenario (happy path)

1. An error happens.
2. Player shows a plain summary.
   1. For example "Network lost, retrying in 4 s (attempt 3 of 10)".
3. Details show the error kind, HTTP status, CDN host.
4. Details show the segment number and position.
5. Details show the next action: retry, refresh links, skip, give up.

## Alternative scenarios and errors

* **2a. Non-fatal error:** Small toast; playback continues.
* **2b. Fatal error:** Overlay stays with a Retry button.
* **5a. Viewer opens diagnostics:** Recent events with timestamps.
* **5b. Viewer presses "Copy details":** Log is copied as text.

## Postconditions

* The error and the player's action are visible to the viewer.
