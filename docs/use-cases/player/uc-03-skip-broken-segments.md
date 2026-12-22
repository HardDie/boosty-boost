# UC-03: Skip broken segments

**Module:** `extension/src/player`
**Status:** In progress
**Actors:** Viewer
**Goal:** Bad frames do not freeze playback
**Preconditions:** Video is playing in our player

## Main scenario (happy path)

1. A media decode error happens.
2. Player reloads the stream at the same position (Shaka has no in-place recovery).
3. Playback continues.

## Alternative scenarios and errors

* **2a. Error repeats at the same spot:** Player skips past the broken segment.
* **1a. Small buffer gap:** Player jumps over the gap.
* **2b. Recovery fails again:** Player reloads the source at the same position.

## Postconditions

* Playback goes on; a toast tells the viewer what was skipped.
