#!/usr/bin/env bash
# Signed-in shots, the MCP SDK client, then the flag-off refusal (which turns
# the flag off; run cleanup.sh and launch.sh again to drive a second time).
# Single steps (flag must be on):
#   drive.sh snapshot <outDir> [read|write]   mcp-snapshot.cjs
#   drive.sh statements <outDir>              mcp-statements.cjs
#   drive.sh keys <outDir>                    empties the API keys, then the AI access dialog
#   drive.sh spending <outDir>                empties the statement tables, then Cards and Spending
#   drive.sh transactions <outDir>            empties the statement tables, then Transactions
#   drive.sh portfolio <outDir>               empties the trades, then the CSPX dashboard
#   drive.sh passkeys <outDir>                empties the passkeys, then Settings > Passkeys and passkey sign-in
#   drive.sh all <outDir>                     every step above except passkeys in one run (about a minute)
#   drive.sh compare <beforeDir> <afterDir> [ignoreRegex]   were two runs identical?
set -euo pipefail

source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"
cd "$ROOT"
require_anonymous

if [ ! -d "$NODE_PREFIX/node_modules/@modelcontextprotocol/client" ] \
  || [ ! -d "$NODE_PREFIX/node_modules/pngjs" ] \
  || [ ! -d "$NODE_PREFIX/node_modules/playwright" ]; then
  echo "drive: installing playwright, pngjs and @modelcontextprotocol/client into $NODE_PREFIX (not the repo)"
  npm install --prefix "$NODE_PREFIX" playwright pngjs @modelcontextprotocol/client@2.4.0
fi
export NODE_PATH="$NODE_PREFIX/node_modules"

case "${1:-}" in
  snapshot) shift; exec node "$SCRIPTS/mcp-snapshot.cjs" "$@" ;;
  statements) shift; exec node "$SCRIPTS/mcp-statements.cjs" "$@" ;;
  compare) shift; exec node "$SCRIPTS/compare.cjs" "$@" ;;
  keys | spending | transactions | portfolio | passkeys | all) exec node "$SCRIPTS/drive-ui.cjs" "$@" ;;
esac

bash "$CSPX_SCRIPTS/doctor.sh" >/dev/null
echo "PASS doctor"

fail=0
node "$SCRIPTS/drive-ui.cjs" signed-in || fail=1
node "$SCRIPTS/mcp-client.cjs" || fail=1

npx convex env remove TEST_SIGNIN_ENABLED
node "$SCRIPTS/drive-ui.cjs" refused || fail=1

if [ "$fail" -eq 0 ]; then
  echo "PASS drive"
else
  echo "FAIL drive" >&2
fi
exit "$fail"
