# UC-08: Switch back to original player

**Module:** `extension/src/page`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The viewer can use Boosty's own player when needed
**Preconditions:** Our player replaced the original one

## Main scenario (happy path)

1. Viewer clicks the toggle to use the original player.
2. Extension removes its player.
3. Extension shows the original Boosty player again.
4. Extension seeks the original video to our position.
   1. It waits for the video's metadata if needed.
   2. It does not start playback.
5. Extension shows a small "Use Boosty Boost player" button under it.

## Alternative scenarios and errors

* **1a. Viewer toggles again:** Our player comes back at the same position.
* **1b. Viewer clicks "Use Boosty Boost player":** The original pauses.
  * Our player replaces it again and starts at the original's position.
  * The original never played: our handed position, else the saved one.
* **1c. The original has no `<video>` yet (feed):** No seek; nothing breaks.
* **1d. The extension is turned on again while the original played:** Ours starts there.

## Postconditions

* The original player is visible and usable.
* The position carries over in both directions.
