#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

rm -rf dist
mkdir -p dist/vendor
cp -R app/. dist/
cp node_modules/maplibre-gl/dist/maplibre-gl.js dist/vendor/maplibre-gl.js
cp node_modules/maplibre-gl/dist/maplibre-gl.css dist/vendor/maplibre-gl.css
cp node_modules/maplibre-gl/LICENSE.txt dist/vendor/maplibre-gl.LICENSE.txt

if command -v wasm-pack >/dev/null 2>&1; then
  wasm-pack build bindings/wasm --target web --release --out-dir "$root/dist/wasm"
else
  echo "wasm-pack not found: advisory valuation worker will be unavailable" >&2
fi
