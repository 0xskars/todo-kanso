#!/usr/bin/env bash
# Renders every image in images/: the board and panel captures (demo/: the real UI against a demo host), the hero, the settings composite, the cover and the icon. macOS, needs Google Chrome and Node; npx fetches esbuild.
# REUSE_CAPTURES=1 skips capturing and lays out the images from demo/captures, for iterating on composite.html, hero.html or cover.html.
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

if [[ "${REUSE_CAPTURES:-}" != 1 ]]; then
  echo "Capturing demo/captures"
  npx -y esbuild@0.25.10 "$art/demo/panel.ts" "$art/demo/board.ts" --bundle --format=iife --outdir="$work/demo" --log-level=warning
  node "$art/demo/shoot.mjs" captures "$work/demo" "$art/demo/captures"
fi
echo "Writing images"
node "$art/demo/shoot.mjs" images "$art/demo/captures" "$root/images"

for theme in dark light; do
  node "$art/demo/shoot.mjs" render "$art/hero.html#$theme" 1600 1000 1.6 "$root/images/hero-$theme.png"
done
node "$art/demo/shoot.mjs" render "$art/cover.html" 1600 1000 1 "$root/images/cover.png"

# The icon is drawn at 1024 on a transparent background and kept at 512 (Orca allows at most 256 KB).
shot "$art/icon.svg" 1024 1024 "$work/icon.png" --default-background-color=00000000
sips -Z 512 "$work/icon.png" --out "$root/images/icon.png" >/dev/null
echo "  images/icon.png"
