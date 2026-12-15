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
