#!/usr/bin/env bash
# Shared settings for verify-statements. Source this file; do not execute it.
# Reuses verify-cspx's lib (repo root, origin, ports) with evidence in /tmp.

export VERIFY_CSPX_EVIDENCE="${VERIFY_STATEMENTS_EVIDENCE:-/tmp/verify-statements}"
source "$(cd "$(dirname "${BASH_SOURCE[0]}")/../../verify-cspx/scripts" && pwd)/lib.sh"

CSPX_SCRIPTS="$ROOT/.agents/skills/verify-cspx/scripts"
SCRIPTS="$ROOT/.agents/skills/verify-statements/scripts"
NODE_PREFIX="${VERIFY_STATEMENTS_NODE:-/tmp/verify-statements-node}"

# The fake user. Matches TEST_USERNAME in convex/users.ts. Not a secret: it
# only works on a local anonymous deployment with TEST_SIGNIN_ENABLED=1.
export TEST_USERNAME="verify-statements"
export TEST_PASSWORD="verify-statements-local-only"
export VERIFY_STATEMENTS_EVIDENCE="$EVIDENCE"
export VERIFY_CSPX_ORIGIN="$ORIGIN"

# Exit unless .env.local names a local anonymous deployment.
require_anonymous() {
  local deployment
  deployment=$(grep -E '^CONVEX_DEPLOYMENT=' "$ROOT/.env.local" 2>/dev/null | head -n 1 | cut -d= -f2- || true)
  case "$deployment" in
    anonymous:?*) ;;
    *)
      echo "FAIL: .env.local CONVEX_DEPLOYMENT='$deployment' is not anonymous:<name>. Refusing to touch it." >&2
      exit 1
      ;;
  esac
  if [ -n "${CONVEX_DEPLOY_KEY:-}" ]; then
    echo "FAIL: CONVEX_DEPLOY_KEY is set. Unset it." >&2
    exit 1
  fi
}
