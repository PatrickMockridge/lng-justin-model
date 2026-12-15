#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

if ! command -v mdbook >/dev/null 2>&1; then
  echo "mdbook is required to build the book. Install it with: cargo install mdbook --locked" >&2
  exit 1
fi

mdbook build book
