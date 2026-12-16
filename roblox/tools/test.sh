#!/usr/bin/env sh
# Runs the Luau tests with the stock Luau CLI (https://github.com/luau-lang/luau/releases).
# Set LUAU to the binary if it is not on PATH.
set -e
LUAU="${LUAU:-luau}"
here="$(cd "$(dirname "$0")/.." && pwd)"
out="${TMPDIR:-/tmp}/orrery-roblox-tests"
mkdir -p "$out"
for t in story server client parity; do
  node "$here/tools/bundle-test.mjs" "$here/tests/$t.luau" "$out/$t.luau"
  echo "== $t"
  "$LUAU" "$out/$t.luau"
done
