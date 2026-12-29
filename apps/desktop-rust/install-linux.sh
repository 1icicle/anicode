#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ -x anicode && -x runtime/node && -f runtime/dist/client/index.html ]] || {
  echo "Extract the complete Anicode Linux archive before installing." >&2
  exit 1
}

app="$HOME/.local/opt/anicode"
bin="$HOME/.local/bin"
data="${XDG_DATA_HOME:-$HOME/.local/share}"
icons="$data/icons/hicolor/256x256/apps"
mkdir -p "$bin" "$data/applications" "$icons" "$(dirname "$app")"
if [[ -e "$app" && ! -f "$app/.anicode-install" ]] ||
   [[ -e "$bin/anicode" && "$(readlink "$bin/anicode" || true)" != "$app/"* ]]; then
  echo "An unrelated file already occupies the Anicode install location." >&2
  exit 1
fi

stage=$(mktemp -d "$HOME/.local/opt/.anicode-XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
mkdir "$stage/new"
cp -a anicode runtime README.md "$stage/new/"
launcher=anicode
# WebKitGTK starts helpers by absolute path. On Arch a private, matching package
# tree can supply them in the window's mount namespace without changing /usr.
if ldd ./anicode | grep 'libwebkit2gtk-4.1.so.0 => not found' >/dev/null; then
  webkit=${ANICODE_WEBKIT_ROOT:-"$app/webkit"}
  if [[ ! -x anicode-host || ! -x "$webkit/usr/lib/webkit2gtk-4.1/WebKitWebProcess" ]] || ! command -v bwrap >/dev/null; then
    echo "Install WebKitGTK 4.1 before installing Anicode." >&2
    exit 1
  fi
  cp -a anicode-host "$stage/new/"
  mkdir "$stage/new/webkit"
  cp -a "$webkit/usr" "$stage/new/webkit/"
  launcher=launch
  cat > "$stage/new/launch" <<'EOF'
#!/bin/sh
set -eu
app=$(dirname "$(readlink -f "$0")")
if [ -e /usr/lib/libwebkit2gtk-4.1.so.0 ]; then
  exec "$app/anicode" "$@"
fi
exec "$app/anicode-host" "$@"
EOF
  chmod +x "$stage/new/launch"
fi
touch "$stage/new/.anicode-install"
if [[ -d "$app" ]]; then mv "$app" "$stage/previous"; fi
if ! mv "$stage/new" "$app"; then
  if [[ -d "$stage/previous" ]]; then mv "$stage/previous" "$app"; fi
  exit 1
fi
ln -sfn "$app/$launcher" "$bin/anicode"
install -m644 anicode.png "$icons/anicode.png"
cat > "$data/applications/anicode.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Anicode
Comment=Work with Codex and Claude Code
Exec="$bin/anicode" %f
Icon=anicode
StartupWMClass=anicode
Categories=Development;IDE;
Terminal=false
EOF
if command -v update-desktop-database >/dev/null; then
  update-desktop-database "$data/applications"
fi
echo "Installed Anicode. Open it from the application menu or run $bin/anicode."
