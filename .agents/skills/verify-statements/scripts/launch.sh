#!/usr/bin/env bash
# verify-cspx's launch, then turn on test sign-in and seed the fake user.
# The only place TEST_SIGNIN_ENABLED is set, and only on a local anonymous deployment.
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$ROOT"

if [ -f .env.local ]; then
  require_anonymous
fi
bash "$CSPX_SCRIPTS/launch.sh"
require_anonymous

npx convex env set TEST_SIGNIN_ENABLED 1
npx convex run users:seedTestUser "{\"password\":\"$TEST_PASSWORD\"}" >/dev/null
echo "launch: TEST_SIGNIN_ENABLED=1 on $(grep -E '^CONVEX_DEPLOYMENT=' .env.local | cut -d= -f2-), seeded $TEST_USERNAME"
echo "PASS launch (verify-statements)"
