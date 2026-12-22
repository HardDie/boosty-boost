# UC-13: Install the helper

**Module:** `helper/install`
**Status:** In progress
**Actors:** User
**Goal:** The helper is registered for one-click updates
**Preconditions:** Chrome installed; a release with helper assets exists

## Main scenario (happy path)

1. User runs the one-line command from the README for their OS.
2. It runs `install.ps1` on Windows or `install.sh` on macOS and Linux.
3. Script registers the native messaging host for the current user.
4. Host manifest allows only the extension's fixed ID.
5. Popup shows that the helper is available.
6. Script downloads the helper and `SHA256SUMS` from the release.
7. Script checks the helper's SHA-256 before installing it.
8. Script writes the helper config with the extension folder.
9. Popup shows "Update helper: vX.Y.Z".

## Alternative scenarios and errors

* **3a. Registration fails:** Script prints the error and the manual steps.
* **2a. No admin rights:** Not needed; install is per user.
* **7a. Checksum mismatch:** Script stops; nothing is installed.
* **8a. Extension folder is empty:** Script unpacks the verified extension zip there.
  * It prints the manual step: Developer mode, "Load unpacked", that folder.
* **8b. Folder not empty and has no `manifest.json`:** Script stops; asks for the right folder.
* **5a. Config missing or broken:** Popup shows "config error" and the message.
* **5b. Helper not registered:** Popup shows "not installed" and the install link.
* **9a. Uninstall:** `-Uninstall` or `--uninstall` removes registration, binary and config.
  * The extension folder goes only with `-RemoveExtension` or `--remove-extension`.

## Postconditions

* The extension can reach the helper (UC-11).
