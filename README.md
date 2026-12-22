# Boosty Boost

A Chrome extension that replaces the video player on [boosty.to](https://boosty.to) with a stable one.

## Status

In development. Nothing to install yet.

## Planned features

- Recovers by itself after network loss or broken video segments, without a page reload.
- Clear error messages instead of a silent error screen.
- Buffer and download speed indicator.
- Resumes where you stopped; remembers speed, quality and volume.
- Playback speed and quality selection.
- Video download in a chosen quality.
- Update button for new GitHub releases.
- Backup video server: by hand, or by itself when the main one fails or is slow.

## Keyboard shortcuts

Click the player first; keys work only inside it.

| Key | Action |
|-----|--------|
| Space, `k` | Play or pause |
| `←` / `→` | Back or forward 5 s |
| `j` / `l` | Back or forward 10 s |
| `↑` / `↓` | Volume |
| `f` | Fullscreen |
| `m` | Mute |
| `<` / `>` | Slower or faster |
| `i` | Show or hide stats |
| `d` | Diagnostics |

## Install

To be written. Builds will be published on the
[Releases](https://github.com/HardDie/boosty-boost/releases) page.

## Update helper

The optional update helper makes the popup's "Update" button a one-click update.
It runs per user; no admin rights. It only downloads releases of this repository.

Windows (PowerShell or `cmd`):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "& ([scriptblock]::Create((irm https://raw.githubusercontent.com/HardDie/boosty-boost/main/helper/install/install.ps1)))"
```

macOS and Linux:

```sh
curl -fsSL https://raw.githubusercontent.com/HardDie/boosty-boost/main/helper/install/install.sh | sh
```

- The default extension folder is `%LOCALAPPDATA%\BoostyBoost\extension` (Windows),
  `~/Library/Application Support/BoostyBoost/extension` (macOS) or `~/.local/share/boosty-boost/extension` (Linux).
- If that folder is empty, the script unpacks the extension there.
  Then open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and pick that folder.
- Another folder: add `-ExtensionDir <path>` (Windows) or `--extension-dir <path>` (macOS, Linux).
- Uninstall: add `-Uninstall` or `--uninstall`.

To pass options on Windows, put them after the closing `)))` inside the quotes.
For macOS and Linux, use `| sh -s -- --extension-dir <path>`.
