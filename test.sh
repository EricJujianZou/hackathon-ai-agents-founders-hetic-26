#!/usr/bin/env bash
# Runs the type check and every unit and API test. Exits non-zero on any failure.
# The demo story test in e2e/ is not run here; it needs the deployed product.
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci --silent
npx tsc --noEmit
npx vitest run --reporter=dot
