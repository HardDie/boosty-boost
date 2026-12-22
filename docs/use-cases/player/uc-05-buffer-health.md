# UC-05: See buffer health

**Module:** `extension/src/player`
**Status:** Implemented
**Actors:** Viewer
**Goal:** The viewer sees if the video can play without stalls
**Preconditions:** Video is loading or playing in our player

## Main scenario (happy path)

1. Seek bar shows buffered ranges.
2. Stats line shows seconds buffered ahead.
3. Stats line shows download speed, quality and bitrate.
4. Health indicator compares download speed with the bitrate.
   1. Green: faster than playback.
   2. Yellow: close to the bitrate.
   3. Red: slower than playback.

## Alternative scenarios and errors

* **4a. Red:** Player suggests a lower quality or pausing to buffer.
* **2a. Stats hidden in settings:** Only the seek bar ranges stay.
* **2b. Viewer toggles the stats:** The `i` button or the `i` key hides or shows the line.
  The choice is saved as `showStats`.
* **4b. Not measured yet:** The indicator shows "Measuring" for the first samples.
* **4c. Indicator not by color only:** Each level has an icon and a word.

## Postconditions

* The viewer knows the buffer state and download speed.
