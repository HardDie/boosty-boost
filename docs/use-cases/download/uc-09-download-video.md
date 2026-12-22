# UC-09: Download video

**Module:** `extension/src/player`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The viewer saves the video file in a chosen quality
**Preconditions:** Video is open in our player

## Main scenario (happy path)

1. Viewer clicks the download button.
2. Player lists the MP4 qualities from the post data.
3. Viewer picks a quality.
4. Extension fetches fresh links from the post API.
5. Extension saves the file with `chrome.downloads`.
6. File is named after the post title.
7. File name: `<title> [<quality>].mp4`, cleaned for Windows.
8. A short "Download started" toast shows in the player.

## Alternative scenarios and errors

* **4a. Fresh links fail:** Error message with details; no download starts.
* **5a. Download fails:** Browser shows the failure in its downloads list.
* **2a. No MP4 files in the post data:** No download button.
* **3a. Quality missing in the fresh data:** Error message; no download starts.
* **5b. Background refuses the request:** Error toast in the player.
  * Link host is not `*.okcdn.ru`, or the file name is unsafe.
* **4b. Paid post:** Fresh links are fetched with the viewer's token, as for playback.

## Postconditions

* The video file is in the browser's download folder.
