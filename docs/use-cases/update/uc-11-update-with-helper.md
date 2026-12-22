# UC-11: Update with helper

**Module:** `extension/src/update`, `helper/`
**Status:** In progress
**Actors:** User, update helper
**Goal:** One click installs the new version
**Preconditions:** Helper installed; a newer release exists

## Main scenario (happy path)

1. User clicks "Update to vX.Y.Z".
2. Extension sends "update" to the helper over native messaging.
3. Helper downloads the release zip from GitHub.
4. Helper checks its SHA-256 against the release.
5. Helper unpacks to a temp folder and swaps it with the extension folder.
6. Helper keeps the old folder for rollback.
7. Extension calls `chrome.runtime.reload()`.
8. The new version runs.

## Alternative scenarios and errors

* **2a. Helper not reachable:** Extension falls back to UC-12.
* **4a. Checksum mismatch:** Helper stops; nothing changes; error shown.
* **5a. Swap fails:** Helper restores the old folder; error shown.
* **3a. Not the latest release:** Helper answers `version_mismatch`.
* **5b. Different manifest key:** Helper stops with `key_mismatch`.
* **5c. Unsafe zip entry:** Helper stops with `bad_package`.
* **5d. Rollback fails:** Helper answers `rollback_failed` with the backup path.
* **2b. Helper config missing:** Helper answers `config`; error shown.
* **3b. Progress:** Popup shows download %, then "Verifying checksum…", then "Installing…".
* **3c. Popup closed mid-update:** The background worker keeps the update going and reloads.
* **2c. Helper silent for 5 s:** Popup shows the helper as unavailable; guided mode stays.
* **3d. Progress bar:** A bar under the text fills; it runs indeterminate until the size is known.

## Postconditions

* The new version is installed, or the old one still works.
