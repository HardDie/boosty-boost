# UC-12: Update without helper

**Module:** `extension/src/update`
**Status:** In progress
**Actors:** User
**Goal:** The user installs the new version by hand with clear steps
**Preconditions:** Helper not installed; a newer release exists

## Main scenario (happy path)

1. User clicks "Update to vX.Y.Z".
2. Extension downloads the zip with `chrome.downloads`.
3. Popup shows the steps.
   1. Unzip over the extension folder.
   2. Press Reload on `chrome://extensions`.
4. User follows the steps; the new version runs.

## Alternative scenarios and errors

* **3a. User wants one-click updates:** Popup links to helper install (UC-13).
* **2a. Download fails:** Popup shows the error.
* **2b. Release has no Chrome zip:** Popup opens the release page.
* **3b. User clicks "Open chrome://extensions":** Popup opens it in a new tab.

## Postconditions

* The new version is installed after the manual steps.
