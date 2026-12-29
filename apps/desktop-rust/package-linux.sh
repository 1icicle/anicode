#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
export T3CODE_WEB_SOURCEMAP=0
pnpm build
cd apps/desktop-rust
cargo build --release --locked --features private-webkit --bin anicode-host
stage=$(mktemp -d target/linux-XXXXXX)
trap 'rm -rf -- "$stage"' EXIT
ANICODE_STAGE_DIR="$stage/Anicode" node stage.mjs
if [[ -n ${ANICODE_WEBKIT_ROOT:-} ]]; then
  # Exercise the same launcher and namespaces that a private WebKit install uses.
  test_home=$(realpath "$stage")
  env -u LD_LIBRARY_PATH HOME="$test_home" XDG_DATA_HOME="$test_home/data" "$stage/Anicode/install.sh"
  python3 smoke.py "$test_home/.local/bin/anicode"
else
  python3 smoke.py "$stage/Anicode/anicode"
fi
tar -C "$stage" -czf "$stage/Anicode-Linux-x64.tar.gz" Anicode
mv "$stage/Anicode-Linux-x64.tar.gz" target/
echo "Built $PWD/target/Anicode-Linux-x64.tar.gz"
