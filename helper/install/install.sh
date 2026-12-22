#!/bin/sh
# Installs the Boosty Boost update helper for the current user.
# macOS and Linux; no sudo. Windows uses install.ps1.
#
#   curl -fsSL https://raw.githubusercontent.com/HardDie/boosty-boost/main/helper/install/install.sh | sh
#   sh install.sh [--extension-dir DIR] [--version X.Y.Z]
#   sh install.sh --uninstall [--remove-extension]
#
# Testing only: BOOSTY_BOOST_API_URL and BOOSTY_BOOST_DOWNLOAD_URL replace
# the GitHub URLs; BOOSTY_BOOST_OS and BOOSTY_BOOST_ARCH replace uname.
set -eu

REPO="HardDie/boosty-boost"
HOST_NAME="com.harddie.boosty_boost"
EXTENSION_ORIGIN="chrome-extension://fndjhinjijfmabehhdgnpdclnhblphhm/"
BINARY_NAME="boosty-boost-helper"
CONFIG_NAME="boosty-boost-helper.config.json"
API_URL="${BOOSTY_BOOST_API_URL:-https://api.github.com/repos/$REPO}"
DOWNLOAD_URL="${BOOSTY_BOOST_DOWNLOAD_URL:-https://github.com/$REPO/releases/download}"

EXTENSION_DIR=""
VERSION=""
UNINSTALL=0
REMOVE_EXTENSION=0
TMP_DIR=""

say() {
  printf '%s\n' "$*"
}

die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

usage() {
  cat <<EOF
Usage: install.sh [options]

Installs the Boosty Boost update helper and registers it with Chrome.

Options:
  --extension-dir DIR  Unpacked extension folder (default: $(default_install_dir)/extension)
  --version X.Y.Z      Release to install (default: latest)
  --uninstall          Remove the helper, its config and the Chrome registration
  --remove-extension   With --uninstall: also remove the extension folder
  -h, --help           Show this help
EOF
}

cleanup() {
  if [ -n "$TMP_DIR" ] && [ -d "$TMP_DIR" ]; then
    rm -rf "$TMP_DIR"
  fi
}

detect_os() {
  os="${BOOSTY_BOOST_OS:-$(uname -s)}"
  case "$os" in
    Darwin | darwin) echo darwin ;;
    Linux | linux) echo linux ;;
    *) die "unsupported OS: $os (use install.ps1 on Windows)" ;;
  esac
}

detect_arch() {
  arch="${BOOSTY_BOOST_ARCH:-$(uname -m)}"
  case "$arch" in
    x86_64 | amd64) echo amd64 ;;
    arm64 | aarch64) echo arm64 ;;
    *) die "unsupported CPU: $arch" ;;
  esac
}

default_install_dir() {
  if [ "$(detect_os)" = darwin ]; then
    echo "$HOME/Library/Application Support/BoostyBoost"
  else
    echo "${XDG_DATA_HOME:-$HOME/.local/share}/boosty-boost"
  fi
}

# Prints one native messaging hosts folder per line.
# Google Chrome always; Chromium only when its profile folder exists.
manifest_dirs() {
  if [ "$(detect_os)" = darwin ]; then
    base="$HOME/Library/Application Support"
    echo "$base/Google/Chrome/NativeMessagingHosts"
    if [ -d "$base/Chromium" ]; then
      echo "$base/Chromium/NativeMessagingHosts"
    fi
  else
    base="${XDG_CONFIG_HOME:-$HOME/.config}"
    echo "$base/google-chrome/NativeMessagingHosts"
    if [ -d "$base/chromium" ]; then
      echo "$base/chromium/NativeMessagingHosts"
    fi
  fi
}

# Escapes a string for a JSON string literal.
json_escape() {
  printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'
}

need() {
  command -v "$1" >/dev/null 2>&1 || die "$1 is required but not installed"
}

fetch() {
  curl -fsSL --retry 3 -o "$2" "$1" || die "download failed: $1"
}

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print $1}'
  else
    die "sha256sum or shasum is required"
  fi
}

# verify FILE NAME: checks FILE against the NAME entry in SHA256SUMS.
verify() {
  expected="$(awk -v name="$2" '$2 == name || $2 == "*" name { print tolower($1); exit }' "$TMP_DIR/SHA256SUMS")"
  [ -n "$expected" ] || die "SHA256SUMS has no entry for $2"
  actual="$(sha256_of "$1")"
  [ "$expected" = "$actual" ] || die "checksum mismatch for $2"
  say "Verified $2"
}

latest_version() {
  fetch "$API_URL/releases/latest" "$TMP_DIR/latest.json"
  tag="$(sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$TMP_DIR/latest.json" | head -n 1)"
  [ -n "$tag" ] || die "no published release found"
  echo "${tag#v}"
}

check_version() {
  printf '%s\n' "$1" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' || die "bad version: $1 (want X.Y.Z)"
}

is_empty_dir() {
  [ ! -e "$1" ] || { [ -d "$1" ] && [ -z "$(ls -A "$1")" ]; }
}

# Reads extensionDir from an existing helper config, if any.
configured_extension_dir() {
  config="$1/$CONFIG_NAME"
  if [ -f "$config" ]; then
    sed -n 's/.*"extensionDir"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$config" | head -n 1 |
      sed -e 's/\\"/"/g' -e 's/\\\\/\\/g'
  fi
}

install_extension() {
  dir="$1"
  zip="boosty-boost-chrome-$VERSION.zip"
  need unzip
  fetch "$DOWNLOAD_URL/v$VERSION/$zip" "$TMP_DIR/$zip"
  verify "$TMP_DIR/$zip" "$zip"
  mkdir -p "$dir"
  unzip -q "$TMP_DIR/$zip" -d "$dir"
  [ -f "$dir/manifest.json" ] || die "the extension zip has no manifest.json"
  say "Unpacked the extension to $dir"
  FIRST_INSTALL=1
}

write_file() {
  # Writes stdin to $1 through a temp file, so a failure never leaves half a file.
  tmp="$1.tmp.$$"
  cat >"$tmp"
  mv -f "$tmp" "$1"
}

do_install() {
  os="$(detect_os)"
  arch="$(detect_arch)"
  need curl
  need awk
  need sed

  TMP_DIR="$(mktemp -d)"
  trap cleanup EXIT
  trap 'exit 130' INT TERM

  if [ -z "$VERSION" ]; then
    VERSION="$(latest_version)"
  fi
  VERSION="${VERSION#v}"
  check_version "$VERSION"
  say "Installing Boosty Boost helper v$VERSION ($os-$arch)"

  install_dir="$(default_install_dir)"
  ext_dir="${EXTENSION_DIR:-$install_dir/extension}"
  asset="$BINARY_NAME-$os-$arch"

  fetch "$DOWNLOAD_URL/v$VERSION/SHA256SUMS" "$TMP_DIR/SHA256SUMS"
  fetch "$DOWNLOAD_URL/v$VERSION/$asset" "$TMP_DIR/$asset"
  verify "$TMP_DIR/$asset" "$asset"

  FIRST_INSTALL=0
  if is_empty_dir "$ext_dir"; then
    install_extension "$ext_dir"
  elif [ ! -f "$ext_dir/manifest.json" ]; then
    die "$ext_dir is not empty and has no manifest.json; pass --extension-dir"
  fi
  ext_dir="$(cd "$ext_dir" && pwd -P)"

  mkdir -p "$install_dir"
  install_dir="$(cd "$install_dir" && pwd -P)"
  binary="$install_dir/$BINARY_NAME"
  chmod 755 "$TMP_DIR/$asset"
  mv -f "$TMP_DIR/$asset" "$binary"
  "$binary" --version >/dev/null || die "the helper binary does not run on this system"
  say "Installed $binary"

  write_file "$install_dir/$CONFIG_NAME" <<EOF
{
  "extensionDir": "$(json_escape "$ext_dir")",
  "repo": "$REPO"
}
EOF
  say "Wrote $install_dir/$CONFIG_NAME"

  manifest_dirs | while IFS= read -r dir; do
    mkdir -p "$dir"
    write_file "$dir/$HOST_NAME.json" <<EOF
{
  "name": "$HOST_NAME",
  "description": "Boosty Boost update helper",
  "path": "$(json_escape "$binary")",
  "type": "stdio",
  "allowed_origins": ["$EXTENSION_ORIGIN"]
}
EOF
    say "Registered $dir/$HOST_NAME.json"
  done

  say ""
  if [ "$FIRST_INSTALL" = 1 ]; then
    say "One manual step left:"
    say "  1. Open chrome://extensions and turn on Developer mode."
    say "  2. Click \"Load unpacked\" and pick: $ext_dir"
  else
    say "Done. Reopen the Boosty Boost popup; it shows the helper version."
  fi
}

do_uninstall() {
  install_dir="$(default_install_dir)"
  ext_dir="${EXTENSION_DIR:-$(configured_extension_dir "$install_dir")}"
  ext_dir="${ext_dir:-$install_dir/extension}"

  manifest_dirs | while IFS= read -r dir; do
    if [ -f "$dir/$HOST_NAME.json" ]; then
      rm -f "$dir/$HOST_NAME.json"
      say "Removed $dir/$HOST_NAME.json"
    fi
  done
  for file in "$install_dir/$BINARY_NAME" "$install_dir/$CONFIG_NAME"; do
    if [ -e "$file" ]; then
      rm -f "$file"
      say "Removed $file"
    fi
  done

  if [ "$REMOVE_EXTENSION" = 1 ]; then
    if [ -f "$ext_dir/manifest.json" ]; then
      rm -rf "$ext_dir" "$ext_dir.bak"
      say "Removed $ext_dir"
    elif [ -e "$ext_dir" ]; then
      say "Kept $ext_dir: it has no manifest.json"
    fi
  fi

  rmdir "$install_dir" 2>/dev/null || true
  say "Uninstalled. Remove Boosty Boost in chrome://extensions if you no longer need it."
}

while [ $# -gt 0 ]; do
  case "$1" in
    --extension-dir)
      [ $# -ge 2 ] || die "--extension-dir needs a value"
      EXTENSION_DIR="$2"
      shift 2
      ;;
    --version)
      [ $# -ge 2 ] || die "--version needs a value"
      VERSION="$2"
      shift 2
      ;;
    --uninstall)
      UNINSTALL=1
      shift
      ;;
    --remove-extension)
      REMOVE_EXTENSION=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *) die "unknown option: $1 (see --help)" ;;
  esac
done

if [ "$REMOVE_EXTENSION" = 1 ] && [ "$UNINSTALL" = 0 ]; then
  die "--remove-extension works only with --uninstall"
fi

if [ "$UNINSTALL" = 1 ]; then
  do_uninstall
else
  do_install
fi
