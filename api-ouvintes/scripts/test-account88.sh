#!/bin/sh
set -eu
SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
API_DIR=$(dirname "$SCRIPT_DIR")
cd "$API_DIR"
exec npx tsx src/scripts/account88-test-runner.ts "${1:-all}"
