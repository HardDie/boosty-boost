# UC-09: Download video

**Module:** `extension/src/player`
**Status:** Planned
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

## Alternative scenarios and errors

* **4a. Fresh links fail:** Error message with details; no download starts.
* **5a. Download fails:** Browser shows the failure in its downloads list.

## Postconditions

* The video file is in the browser's download folder.
