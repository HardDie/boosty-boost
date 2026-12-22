# UC-04: See error details

**Module:** `extension/src/player`
**Status:** Implemented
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
* **5c. Viewer presses `d` in the player:** Diagnostics open or close.
* **5d. Clipboard is denied:** The report shows in a text box to copy by hand.
* **5e. Viewer presses Retry:** Overlay hides; the player reloads at the kept position.
* **5f. Copied URLs:** Signatures, client IPs and tokens are masked.
* **5g. Viewer looks for diagnostics:** A wrench button at the top left, labeled "Diagnostics".

## Postconditions

* The error and the player's action are visible to the viewer.
