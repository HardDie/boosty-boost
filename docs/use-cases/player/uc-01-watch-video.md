# UC-01: Watch video in replacement player

**Module:** `extension/src/player`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The post video plays in our player instead of Boosty's
**Preconditions:** Extension installed; viewer opens a boosty.to post with a recorded video

## Main scenario (happy path)

1. Viewer opens a post page.
2. Content script finds the Boosty video player.
3. Extension reads the `ok_video` data for the post.
4. Extension stops and hides the original player.
5. Extension mounts its player in a Shadow DOM in the same place.
6. Viewer presses play on the cover (poster, title, play button).
7. Player loads the DASH manifest with Shaka Player and plays (ADR 010).

## Alternative scenarios and errors

* **3a. Post data cannot load (network, HTTP, bad data):** Our box says why and offers "Use Boosty player".
* **7a. DASH cannot play or is missing:** Player tries HLS, then MP4.
* **2a. Single-page navigation:** Detection runs again on the new post.
* **7b. Controls:** Play, seek bar, volume, time, quality and speed menu, PiP, fullscreen.
* **7c. Keyboard:** Keys work while focus is inside the player (UC-07).
* **7d. Playback fails:** The recovery machine retries; a status line says what happens (UC-02).
* **3b. Paid post, viewer signed in and subscribed:** The post request carries the viewer's token; the video plays in our player.
* **3c. No access, or no playable video in the post:** Boosty's player comes back at once; no error box, no switch button.

## Postconditions

* The video plays in our player; the original player is stopped.
* The CDN sees the original's request form: `bytes=A-B` in the query.
