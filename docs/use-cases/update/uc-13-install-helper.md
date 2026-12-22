# UC-13: Install the helper

**Module:** `helper/install`
**Status:** Planned
**Actors:** User
**Goal:** The helper is registered for one-click updates
**Preconditions:** Extension installed unpacked with its fixed ID

## Main scenario (happy path)

1. User downloads the helper for their OS from the release.
2. User runs `install.ps1` on Windows or `install.sh` on macOS and Linux.
3. Script registers the native messaging host for the current user.
4. Host manifest allows only the extension's fixed ID.
5. Popup shows that the helper is available.

## Alternative scenarios and errors

* **3a. Registration fails:** Script prints the error and the manual steps.
* **2a. No admin rights:** Not needed; install is per user.

## Postconditions

* The extension can reach the helper (UC-11).
