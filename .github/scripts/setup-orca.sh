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
if [ "${RUNNER_OS:-}" = Windows ]; then
  # The installer holds the app as a 7z archive, laid out as the Linux package's /opt/Orca.
  7z x -y -o"$root/setup" "$cache/$asset" '$PLUGINSDIR/app-64.7z' >/dev/null
  7z x -y -o"$root" "$root/setup/\$PLUGINSDIR/app-64.7z" \
    resources/orcad-template/out \
    resources/plugins \
    resources/app.asar.unpacked/resources/plugins >/dev/null
  resources="$root/resources"
else
  dpkg-deb --fsys-tarfile "$cache/$asset" | tar -x -C "$root" \
    ./opt/Orca/resources/orcad-template/out \
    ./opt/Orca/resources/plugins \
    ./opt/Orca/resources/app.asar.unpacked/resources/plugins
  resources="$root/opt/Orca/resources"
fi
# The CLI looks for the test kit beside the typings; the package keeps it unpacked from the app archive.
cp "$resources"/app.asar.unpacked/resources/plugins/declarative/*.mjs "$resources/plugins/declarative/"

mkdir -p "$root/bin"
printf '#!/usr/bin/env bash\nexec node "%s" "$@"\n' "$resources/orcad-template/out/cli/index.js" > "$root/bin/orca"
chmod +x "$root/bin/orca"
echo "$root/bin" >> "$GITHUB_PATH"
echo "Orca CLI ${version} ready"
