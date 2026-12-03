#!/usr/bin/env bash
# Renders images/icon.png (icon.svg, drawn at 1024 on a transparent background, kept at 512: Orca allows at most 256 KB) and images/cover.png (cover.html at 1600×1000). macOS, needs Google Chrome.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
art="$root/.github/art"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

shot() { # <file> <width> <height> <png> [extra flags]
  "$chrome" --headless=new --user-data-dir="$work/chrome" --no-first-run --disable-gpu --hide-scrollbars \
    --force-device-scale-factor=1 --window-size="$2,$3" "${@:5}" --screenshot="$4" "file://$1" >/dev/null 2>&1
}

shot "$art/icon.svg" 1024 1024 "$work/icon.png" --default-background-color=00000000
sips -Z 512 "$work/icon.png" --out "$root/images/icon.png" >/dev/null
shot "$art/cover.html" 1600 1000 "$root/images/cover.png"
echo "Wrote images/icon.png and images/cover.png"
