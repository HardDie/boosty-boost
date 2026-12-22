# UC-07: Change speed and quality

**Module:** `extension/src/player`
**Status:** Planned
**Actors:** Viewer
**Goal:** The viewer picks speed, quality and volume, and they are remembered
**Preconditions:** Video is open in our player

## Main scenario (happy path)

1. Viewer picks a playback speed, for example 0.5x to 3x.
2. Viewer picks a quality: Auto or one rendition, 144p to 2160p.
3. Player applies both without losing the position.
4. Speed, quality and volume are saved for the next videos.

## Alternative scenarios and errors

* **1a. Keyboard:** `<` and `>` change speed; space, arrows, `f`, `m` work too.
* **2a. Saved quality missing in a video:** Player uses the nearest lower one.

## Postconditions

* The next video starts with the saved speed, quality and volume.
