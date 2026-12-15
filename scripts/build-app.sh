#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

rm -rf dist
mkdir -p dist/cases
cp app/index.html app/styles.css app/main.js app/worker.js app/ui-state.js app/serial-queue.js app/world-path.js app/favicon.svg dist/
cp cases/demo.json dist/cases/demo.json
wasm-pack build bindings/wasm --target web --out-dir "$root/dist/pkg" --out-name justin
