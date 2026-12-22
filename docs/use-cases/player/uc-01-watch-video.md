# UC-01: Watch video in replacement player

**Module:** `extension/src/player`
**Status:** Planned
**Actors:** Viewer
**Goal:** The post video plays in our player instead of Boosty's
**Preconditions:** Extension installed; viewer opens a boosty.to post with a recorded video

## Main scenario (happy path)

1. Viewer opens a post page.
2. Content script finds the Boosty video player.
3. Extension reads the `ok_video` data for the post.
4. Extension stops and hides the original player.
5. Extension mounts its player in a Shadow DOM in the same place.
6. Player loads the HLS stream with hls.js.
7. Viewer presses play; video plays.

## Alternative scenarios and errors

* **3a. No video data:** Original player stays; a notice says why.
* **6a. MSE fails or no HLS URL:** Player uses the MP4 fallback.
* **2a. Single-page navigation:** Detection runs again on the new post.

## Postconditions

* The video plays in our player; the original player is stopped.
