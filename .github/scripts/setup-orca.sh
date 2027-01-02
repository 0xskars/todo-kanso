#!/usr/bin/env bash
# Installs the `orca` CLI from Orca's Linux package or Windows installer, pinned and checksum-verified, without the app.
set -euo pipefail

manifest="${1:-.github/orca.json}"
version="$(jq -r .version "$manifest")"
if [ "${RUNNER_OS:-}" = Windows ]; then
  asset="orca-windows-setup.exe"
  sha256="$(jq -r .windowsSha256 "$manifest")"
else
  asset="orca-ide_${version}_amd64.deb"
  sha256="$(jq -r .sha256 "$manifest")"
fi
# The Windows installer's name has no version, so cached files sit in a folder per version.
cache="${ORCA_CACHE_DIR:-$RUNNER_TEMP/orca-cache}/$version"
root="$RUNNER_TEMP/orca"

mkdir -p "$cache"
if [ ! -f "$cache/$asset" ]; then
  curl -fsSL --retry 3 -o "$cache/$asset" "https://github.com/stablyai/orca/releases/download/v${version}/${asset}"
fi
# Checked from inside the folder: a Windows path's backslashes would read as escapes in the check line.
(cd "$cache" && echo "${sha256}  ${asset}" | sha256sum -c -)

rm -rf "$root" && mkdir -p "$root"
# The bundled CLI resolves both typings and the test kit relative to the orcad template.
if [ "${RUNNER_OS:-}" = Windows ]; then
  template=resources/orcad-template
  7z x -y -o"$root/setup" "$cache/$asset" '$PLUGINSDIR/app-64.7z' >/dev/null
  7z x -y -o"$root" "$root/setup/\$PLUGINSDIR/app-64.7z" \
    "$template/out" \
    "$template/resources/plugins" >/dev/null
else
  template=./opt/Orca/resources/orcad-template
  dpkg-deb --fsys-tarfile "$cache/$asset" | tar -x -C "$root" \
    "$template/out" \
    "$template/resources/plugins"
fi

mkdir -p "$root/bin"
printf '#!/usr/bin/env bash\nexec node "%s" "$@"\n' "$root/$template/out/cli/index.js" > "$root/bin/orca"
chmod +x "$root/bin/orca"
echo "$root/bin" >> "$GITHUB_PATH"
echo "Orca CLI ${version} ready"
