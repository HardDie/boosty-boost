# UC-07: Change speed and quality

**Module:** `extension/src/player`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The viewer picks speed, quality and volume, and they are remembered
**Preconditions:** Video is open in our player

## Main scenario (happy path)

1. Viewer picks a playback speed, 0.25x to 4x, in the settings menu.
2. Viewer picks a quality in the same menu: Auto or one rendition, 144p to 2160p.
3. Player applies both without losing the position.
4. Speed, quality and volume are saved for the next videos.

## Alternative scenarios and errors

* **1a. Keyboard:** `<` and `>` change speed; space, arrows, `f`, `m` work too.
* **2a. Saved quality missing in a video:** Player uses the nearest lower one.
* **1b. More keys:** `k` plays or pauses; `j` and `l` seek 10 s; up and down change volume.
* **1c. Keys and focus:** Keys work only while focus is inside the player.
* **2b. Auto:** Quality follows bandwidth, capped to the player size.
* **1d. Space after a mouse click:** Space plays or pauses, even right after a button click.
* **1e. Space after Tab:** Space presses the button that Tab reached.
* **1f. Non-Latin layout:** Letter keys work by their place, for example `f` on a Russian layout.

## Postconditions

* The next video starts with the saved speed, quality and volume.
