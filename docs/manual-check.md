# Manual check

A short check in your own Chrome on Windows.
The e2e suite (`mise run ext:e2e`) covers the same areas with a fake site.
This list checks the real site, the real CDN and a real install.

Test post: https://boosty.to/pixel_devil/posts/26c93455-3a76-4c9a-b0a1-d4dbb3ab22e9

## 1. Load unpacked

1. Build: `mise run ext:build`, or unzip a release zip into a folder.
2. Open `chrome://extensions`; turn on Developer mode.
3. "Load unpacked"; pick `extension/.output/chrome-mv3` (or the unzipped folder).
4. The ID is `fndjhinjijfmabehhdgnpdclnhblphhm`.

## 2. Test video

1. Open the test post.
2. Our player shows the cover, title and a play button.
3. Press play; video and sound start.
4. DevTools, Network: media URLs carry `bytes=`; no `Range` request header.

## 3. Network loss

1. While it plays, DevTools, Network: set "Offline".
2. A toast says the network is offline; no error loop.
3. Seek forward a few minutes.
4. Set "No throttling" again.
5. Playback resumes at the seek target by itself.
6. Block `*.okcdn.ru` (Network request blocking) for 20 s.
7. The overlay counts down the retry; unblock; playback goes on.

## 4. Quality, speed, resume

1. Menu, Quality: pick 360p; the stats line shows 360p.
2. Press `>` twice; speed is 1.5×.
3. Press `i`; the stats line hides; press `i` again.
4. Pause at some minute; reload the page; press play.
5. It resumes at that minute, at 1.5× and 360p.

## 5. Download

1. Click the download button; pick the lowest quality.
2. A "Download started" toast shows.
3. Chrome's downloads list shows `<post title> [144p].mp4`.
4. Cancel it if you do not need the file.

## 6. Quick disable

1. Play the video; open the extension popup.
2. Turn "Enabled on boosty.to" off.
3. Our player goes away; Boosty's own player is back; no reload.
4. Turn it on; our player returns.
5. Click "Use Boosty player" under our player; Boosty's player is back.

## 7. Update popup

1. Open the popup.
2. It shows the installed version and "Update helper: not installed".
3. "Check now": no release yet means "Up to date (no releases yet)."
4. Once a newer release exists: "Update to vX.Y.Z" shows.
5. Without the helper, it downloads the zip and lists the manual steps.

## 8. Helper install (`install.ps1`)

1. Needs a published release with helper assets.
2. Run the one-line PowerShell command from the README.
3. It uses `%LOCALAPPDATA%\BoostyBoost\extension`, or the folder given with `-ExtensionDir`.
4. It reports a verified checksum and the registered host.
5. Reopen the popup: "Update helper: vX.Y.Z".
6. With a newer release, "Update to vX.Y.Z" updates and reloads the extension.

## 9. Report

1. On a problem, press `d` in the player, then "Copy details".
2. Check that `sig` and `srcIp` values show as `***`.
3. Paste the report into a GitHub issue.

## 10. Switching players keeps the position

1. On a post page, play our player to about 1 minute.
2. Click "Use Boosty player".
3. Boosty's player is paused at about the same spot.
   1. If it starts from 0 instead, report it (ADR 008, risk 7).
4. Seek Boosty's player elsewhere and play it a few seconds.
5. Click "Use Boosty Boost player"; ours continues at that spot.

## 11. Backup video server

1. The bar under the video shows "Server: Main".
2. Click it: it shows "Backup"; playback continues at the same spot.
3. The stats line shows "Backup server"; hover shows the host.
4. Reload the page: it is back on "Main" (choice is per video).
5. Slow network: DevTools → Network → throttle to "Slow 4G".
   1. After about 20 s of red health, a toast says it switched to the backup server.

## 12. Paid posts (needs a subscription)

1. Sign in to boosty.to with an account that has the subscription.
2. Open a paid post you can watch: our player plays it.
3. DevTools → Network → the `/v1/blog/…/post/…` call:
   1. It sends `Authorization: Bearer …`.
   2. `okcdn.ru` requests send no `Authorization` and no cookies.
4. Download a paid video: it starts; the fresh-link call sends the token.
5. A paid post you cannot watch: Boosty's own page stays as is, no error box.
6. Press `d`, "Copy details": the report has no token.
