# Boosty Boost

A Chrome extension that replaces the video player on [boosty.to](https://boosty.to) with a stable one.

![Boosty Boost player in a boosty.to post](docs/images/player-light.png)

## Status

Early releases for personal use. Chrome only; Windows first, macOS and Linux work too.

## Features

- Recovers by itself after network loss or broken video segments, without a page reload.
- Clear error messages instead of a silent error screen.
- Buffer and download speed indicator.
- Resumes where you stopped; remembers speed, quality and volume.
- Playback speed and quality selection.
- Video download in a chosen quality.
- Update button for new GitHub releases.
- Backup video server: by hand, or by itself when the main one fails or is slow.
- Paid posts play when you are signed in to boosty.to and subscribed; otherwise Boosty's player stays.

## Keyboard shortcuts

Click the player first; keys work only inside it.
They also work on non-Latin layouts, such as Russian.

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

Boosty Boost is not in the Chrome Web Store.
You load it into Chrome as an unpacked extension, once.

### Option 1: install script (recommended)

The script downloads the latest release, checks its SHA-256 and unpacks the extension.
It also installs the [update helper](#update-helper), so later updates take one click.

1. Run the command for your system from [Update helper](#update-helper) below.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder the script printed.
   - Windows: `%LOCALAPPDATA%\BoostyBoost\extension`
4. Open any video post on boosty.to; our player replaces Boosty's.

### Option 2: by hand

1. Download `boosty-boost-chrome-X.Y.Z.zip` from the
   [latest release](https://github.com/HardDie/boosty-boost/releases/latest).
2. Unzip it into a folder you keep, for example `Documents\BoostyBoost`.
3. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick that folder.

Without the helper, the popup's "Update" button downloads the new zip and lists the steps:
unzip it over the same folder, then press **Reload** on the extension in `chrome://extensions`.

### Good to know

- Do not move or delete the folder: Chrome loads the extension from it.
- Developer mode must stay on. Chrome may warn about developer-mode extensions; this is expected.
- Turn the extension off without a page reload: popup switch or `Alt+Shift+B`.
- Something wrong? Press `d` in the player, click "Copy details" and open an
  [issue](https://github.com/HardDie/boosty-boost/issues).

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
