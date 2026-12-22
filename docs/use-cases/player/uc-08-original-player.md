# UC-08: Switch back to original player

**Module:** `extension/src/page`
**Status:** In progress
**Actors:** Viewer
**Goal:** The viewer can use Boosty's own player when needed
**Preconditions:** Our player replaced the original one

## Main scenario (happy path)

1. Viewer clicks the toggle to use the original player.
2. Extension removes its player.
3. Extension shows the original Boosty player again.

## Alternative scenarios and errors

* **1a. Viewer toggles again:** Our player comes back at the same position.

## Postconditions

* The original player is visible and usable.
