# UC-14: Quick disable without page reload

**Module:** `extension/src/page`, `extension/src/popup`
**Status:** Implemented
**Actors:** Viewer
**Goal:** Boosty works as without the extension, at once, in every open tab
**Preconditions:** The extension is installed; a boosty.to tab is open

## Main scenario (happy path)

1. Viewer opens the extension popup.
2. Viewer turns off the switch "Enabled on boosty.to".
3. The setting `enabled` is saved in `chrome.storage.local`.
4. Every boosty.to tab gets the change at once.
5. Each tab stops watching the page.
6. Each tab removes our players.
7. Each tab shows every original Boosty player again.
8. The page is not reloaded.

## Alternative scenarios and errors

* **1a. Keyboard shortcut:** Viewer presses Alt+Shift+B (⌥⇧B on macOS).
  * The background flips `enabled`; steps 3 to 8 follow.
  * The key can be changed at `chrome://extensions/shortcuts`.
* **2a. Viewer turns the switch on again:** Our players come back without a reload.
* **2b. Viewer toggles many times fast:** The last state wins; no player is mounted twice.
* **3a. Saving fails:** The switch goes back and the popup shows the error.
* **4a. Extension disabled, removed or reloaded in `chrome://extensions`:**
  * The old content script loses its extension context.
  * It notices the closed port or a missing `runtime.id` within a second.
  * It restores every original player and stops for good.
  * No error from the extension reaches the page.
* **4b. A tab opened while off:** Nothing is changed on the page.

## Postconditions

* Original Boosty players are visible and usable.
* No extension observer, timer or element is left on the page.
* `enabled` keeps its value for new tabs.
