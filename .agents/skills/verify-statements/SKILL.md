---
name: verify-statements
description: "Sign in to the real app as a fake local user and prove signed-in pages and MCP work: Playwright shots of /dashboard at 1280 and 390, the mobile sheet, the MCP SDK client, and the flag-off refusal. Use when signed-in pages, the sidebar, /api/mcp, or the test sign-in change."
---

# Verify signed-in pages with a test-only sign-in

Pages behind `/dashboard` need a session, and the only real sign-in is GitHub. For local verification this skill uses a test-only username + password sign-in (`api.auth.signInWithUsernamePassword`, from `@convex-dev/auth/methods/username-password`). Convex refuses it unless the deployment env var `TEST_SIGNIN_ENABLED` is exactly `"1"`, and even then `internal.users.onTestSignIn` admits only the username `verify-statements`. There is no sign-up function and no UI for it; cloud deployments never have the flag, so it does nothing in prod.

This skill reuses `verify-cspx`: its `lib.sh`, `launch.sh`, `doctor.sh` and `cleanup.sh` run unchanged, with `VERIFY_CSPX_EVIDENCE=/tmp/verify-statements`. Read `../verify-cspx/SKILL.md` for ports, ready lines and the anonymous-deployment rules.

Order: Launch, Drive, Cleanup. All evidence, including every screenshot, goes to `/tmp/verify-statements/` (override with `VERIFY_STATEMENTS_EVIDENCE`). Never write screenshots into the repo.

## Launch

```bash
.agents/skills/verify-statements/scripts/launch.sh
```

1. Refuses if `.env.local` names a deployment that isn't `anonymous:<name>`, or if `CONVEX_DEPLOY_KEY` is set.
2. Runs verify-cspx's `launch.sh` (local anonymous Convex on 127.0.0.1:3210, then `next dev` on :3000).
3. Checks the deployment is anonymous again, then `npx convex env set TEST_SIGNIN_ENABLED 1` and `npx convex run users:seedTestUser` (creates the `verify-statements` user and its password).

This is the only script that sets `TEST_SIGNIN_ENABLED`. Don't pipe its output into another command: `next dev` keeps the pipe open.

## Drive

```bash
.agents/skills/verify-statements/scripts/drive.sh
```

Installs `playwright`, `pngjs` and `@modelcontextprotocol/client@2.4.0` under `/tmp/verify-statements-node` (not the repo), runs verify-cspx's doctor, then:

1. `drive-ui.cjs signed-in`: Google Chrome (`channel: "chrome"`) signs in by POSTing the sign-in mutation to the app's own `/auth/signin` proxy, so the session lands in the httpOnly cookie as it does for GitHub. It fails unless `/dashboard` stays on `/dashboard` with the `CSPX Tracker` header and the `Transactions` heading, at both widths.
2. `mcp-client.cjs`: signs in directly against Convex, creates an API key for the fake user, connects the official MCP SDK client to `/api/mcp`, expects exactly the eleven tools (four CSPX, seven statement), and calls `list_transactions`.
3. Removes `TEST_SIGNIN_ENABLED`, then `drive-ui.cjs refused`: the same sign-in must return the `ConvexError` "Unauthorized: this application is private." and `/dashboard` must land on `/sign-in`.

Step 3 leaves the flag off. To drive again, run Cleanup then Launch.

### Everything, and proving a refactor changed nothing

```bash
.agents/skills/verify-statements/scripts/drive.sh all /tmp/verify-statements/before
# make the change
.agents/skills/verify-statements/scripts/drive.sh all /tmp/verify-statements/after
.agents/skills/verify-statements/scripts/drive.sh compare /tmp/verify-statements/before /tmp/verify-statements/after
```

`all` runs every single step below except `passkeys` in about a minute (trades and statements use separate tables, so they run side by side). `compare` checks the two folders file by file: screenshots pixel by pixel, the page HTML saved next to each shot, CSV downloads and MCP results. Ids, times and key prefixes are blanked. Two runs of the same code match, so a `DIFF` is a real change. A `NOTE` is a few pixels of text smoothing, which varies between runs. Take both runs on the same day: the seeded months follow today's date.

Drives reuse their browser sessions from `/tmp/verify-statements/sessions`, because password sign-in is limited to 5 attempts, then 1 a minute.

### CSPX dashboard

```bash
.agents/skills/verify-statements/scripts/drive.sh portfolio /tmp/verify-statements/<name>
```

Empties the trades, then `drive-ui.cjs portfolio` uses every control at 1280 and 390 (`pNN-*.png`): add a buy and a sell, the oversell message, CSV import (template, bad header, bad rows, good file), CSV export, delete, price override, privacy, a loss, and dark mode. The position is valued at a fixed $700, so nothing depends on the live price.

### MCP before/after snapshots

```bash
.agents/skills/verify-statements/scripts/drive.sh snapshot /tmp/verify-statements/<name> [read|write]
```

Runs only `mcp-snapshot.cjs` (flag must be on). Without a scope it seeds two fixed trades if the fake user has none, then writes `tools.json`, `list_transactions.json` and `get_portfolio_summary.json` (valued at a fixed `priceUSD`, so only `price.asOf` changes between runs). With a scope it creates a key of that scope and writes `add_purchase-<scope>.json`. Local data persists across Cleanup/Launch, so a before and an after run are comparable.

### Statement tools and the key dialog

```bash
.agents/skills/verify-statements/scripts/drive.sh statements /tmp/verify-statements/<name>
.agents/skills/verify-statements/scripts/drive.sh keys /tmp/verify-statements/<name>
```

`statements` runs `mcp-statements.cjs`: seeds the card UOB ··4821 for the fake user with `npx convex import` if missing, then imports a statement for the latest card-month not yet imported (dry run, import, re-import, unknown card), replaces it with corrected rows, and checks read keys are refused by the write tools. One JSON file per step and a PASS/FAIL line per check. Each run uses a new month, so it is repeatable until the last 12 months are all imported.

`keys` runs `drive-ui.cjs keys`: signs in, opens AI access, and shoots the scope picker at 1280 and 390 and the Read only badge after creating a read-only key (`keys-dialog-*.png`).

### Spending page and Settings > Cards

```bash
.agents/skills/verify-statements/scripts/drive.sh spending /tmp/verify-statements/<name>
```

Empties `cards`, `statements`, `spendRows` and `merchantRules` on the local anonymous deployment (`npx convex import --replace` of an empty file), then runs `drive-ui.cjs spending`: empty Spending and Cards pages; two cards added, refused (bad last 4, duplicate), renamed and reordered through the UI; six months of statements for both cards imported over MCP (with a price rise, an FX fee and a duplicate); then the populated page, flags, chart ranges (12m, 6m and YTD at both widths; each fails unless every stacked area has one point exactly on each month label, raised only in the seeded months), month picker, sidebar, mobile sheet, dark mode and the CSPX dashboard, at 1280 and 390 (`NN-*.png`).

### Transactions page

```bash
.agents/skills/verify-statements/scripts/drive.sh transactions /tmp/verify-statements/<name>
```

The same emptying, then `drive-ui.cjs transactions`: the empty state; two cards added with the Cards page's session mutation and the same six months imported over MCP (39 outgoing rows, two pages, with flags); then, at 1280 and 390 (`tNN-*.png`), the default list, each filter and a combined one (row counts checked against the seeded data), one whole statement (payment included, file name and matching totals, its CSV), sort by amount both ways, an inline category change (the Groceries total moves by the row's amount), apply-to-merchant (every row of the merchant changes, and `list_categories` over MCP returns the rule: `t15-list_categories.json`), the row menu, an exclude (the Spending page's outgoing and the shown total drop by exactly that row), a dismissed flag, bulk re-categorise, page 2, the filtered-empty state, the privacy eye, dark mode, the sidebar and the mobile menu. Three CSV exports are downloaded and their row counts compared with the filter's (`t27-export-*.csv`, `t27-export.json`). Signs in twice, like `spending`.

### Passkeys

```bash
.agents/skills/verify-statements/scripts/drive.sh passkeys /tmp/verify-statements/<name>
```

Empties the passkeys, then `drive-ui.cjs passkeys` uses Chrome's simulated authenticator (`kNN-*.png`): a cancelled prompt, a first passkey, a second one refused on the same device, the "Sign in again" dialog with the passkey and with GitHub, dark mode, the mobile menu, sign-in with the passkey, a failed fingerprint, an account that is no longer allowed, a removed passkey, and another address, where passkeys are off.

- GitHub is faked: its page sends the browser straight back, and the test user's sign-in answers for it.
- The 10-minute limit is reached by moving `_creationTime` of the local sessions.
- It sets `ALLOWED_GITHUB_LOGIN` to the test user's email and `PASSKEY_ORIGIN` to another address on the local deployment, and puts both back.

It isn't part of `all`, because those changes would affect the drives beside it.

| File in `/tmp/verify-statements/` | What |
| --- | --- |
| `01-sign-in-1280.png` | `/sign-in` before signing in. |
| `02-dashboard-1280.png` | Signed-in `/dashboard`, desktop sidebar expanded. |
| `03-dashboard-390.png` | Signed-in `/dashboard` at 390 px. |
| `04-mobile-sheet-390.png` | The mobile sidebar sheet open. |
| `05-dashboard-sidebar-collapsed-1280.png` | Desktop sidebar collapsed with the trigger. |
| `06-flag-off-refused-1280.png`, `06-flag-off-refusal.json` | Flag off: the refused attempt and where `/dashboard` landed. |
| `mcp.json` | Server info, tool names, `list_transactions` result, key prefix only. |
| `convex-dev.log`, `next-dev.log`, `*.pid`, `doctor.txt`, `cleanup.txt` | From the verify-cspx scripts. |

## Cleanup

```bash
.agents/skills/verify-statements/scripts/cleanup.sh
```

Removes `TEST_SIGNIN_ENABLED` from the local deployment while it is still running, then runs verify-cspx's `cleanup.sh`, which stops only the recorded PIDs. Evidence stays.
