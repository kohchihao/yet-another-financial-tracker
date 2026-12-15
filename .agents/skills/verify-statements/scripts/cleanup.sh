#!/usr/bin/env bash
# Turn test sign-in off, then stop what launch.sh started (verify-cspx's cleanup).
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$ROOT"

if [ -f "$EVIDENCE/convex.pid" ] && kill -0 "$(cat "$EVIDENCE/convex.pid")" 2>/dev/null; then
  require_anonymous
  npx convex env remove TEST_SIGNIN_ENABLED
fi
bash "$CSPX_SCRIPTS/cleanup.sh"
