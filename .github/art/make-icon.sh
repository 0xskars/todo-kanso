#!/usr/bin/env bash
# Renders .github/art/icon.svg to images/icon.png: drawn at 1024 on a transparent background, kept at 512 (Orca allows at most 256 KB). macOS, needs Google Chrome.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

"$chrome" --headless=new --user-data-dir="$work/chrome" --no-first-run --disable-gpu --hide-scrollbars \
  --force-device-scale-factor=1 --window-size=1024,1024 --default-background-color=00000000 \
  --screenshot="$work/icon.png" "file://$root/.github/art/icon.svg" >/dev/null 2>&1
sips -Z 512 "$work/icon.png" --out "$root/images/icon.png" >/dev/null
echo "Wrote images/icon.png"
