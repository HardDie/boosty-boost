# UC-10: See available update

**Module:** `extension/src/update`
**Status:** In progress
**Actors:** Extension, user
**Goal:** The user learns about a new release
**Preconditions:** Extension installed; internet available

## Main scenario (happy path)

1. Extension checks GitHub Releases once a day.
2. It compares the latest tag with its own version.
3. A newer version sets a badge on the extension icon.
4. Popup shows the installed version.
5. Popup shows "Update to vX.Y.Z" with the changelog.

## Alternative scenarios and errors

* **2a. No newer version:** Popup shows "Up to date".
* **1a. Check fails:** Popup shows the error; next check runs later.
* **1b. Rate limited:** Popup shows when GitHub allows the next call.
* **1c. User clicks "Check now":** Popup checks at once.

## Postconditions

* The user sees whether an update exists.
