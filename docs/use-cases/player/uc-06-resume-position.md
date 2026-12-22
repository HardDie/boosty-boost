# UC-06: Resume watch position

**Module:** `extension/src/storage`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The video starts where the viewer stopped
**Preconditions:** Viewer watched part of this video before on this device

## Main scenario (happy path)

1. Player saves the position per video while playing.
2. Position goes to `chrome.storage.local`.
3. Viewer opens the same video later.
4. Player starts at the saved position.

## Alternative scenarios and errors

* **4a. Video was watched to the end:** Player starts from the beginning.
* **2a. Storage fails:** Playback continues; position is not saved.
* **4b. No local position:** Player starts at Boosty's saved time code, if any.
* **1a. Pause, end, page hide, unmount:** The position is written at once.
* **1b. Boosty's own resume point:** Also sent to Boosty, like the original (ADR 009).

## Postconditions

* The saved position is on this device only.
