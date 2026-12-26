#!/usr/bin/env bash
set -euo pipefail
python3 -m http.server 8080 --directory www >/dev/null 2>&1 &
server=$!
google-chrome --headless=new --no-sandbox --remote-debugging-port=9222 --remote-allow-origins='*' \
  --user-data-dir="$(mktemp -d)" http://localhost:8080/ >/dev/null 2>&1 &
browser=$!
trap 'kill $server $browser 2>/dev/null || true' EXIT
node tests/e2e.mjs web 9222
