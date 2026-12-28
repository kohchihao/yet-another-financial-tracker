# Feature map

The files behind each feature. For the folder layout, rules and words, read `AGENTS.md`. `docs/docs.test.ts` fails when a file named here or in `AGENTS.md` doesn't exist, or when a feature or Convex module is missing from this page.

| Feature | Route | Code |
| --- | --- | --- |
| [Portfolio](#portfolio) | `/dashboard` | `features/portfolio/` |
| [Spending](#spending) | `/dashboard/spending` | `features/statements/spending/` |
| [Statement transactions](#statement-transactions) | `/dashboard/transactions` | `features/statements/transactions/` |
| [Cards](#cards) | `/dashboard/settings/cards` | `features/statements/cards/` |
| [MCP server and API keys](#mcp-server-and-api-keys) | `/api/mcp` | `features/mcp/` |
| [Sign-in](#sign-in) | `/sign-in`, `/auth/*` | `features/auth/`, `proxy.ts` |
| [Passkeys](#passkeys) | `/dashboard/settings/passkeys`, `/sign-in` | `features/auth/passkeys/` |
| [Shell and privacy](#shell-and-privacy) | every signed-in page | `features/shell/`, `features/privacy/` |
| [Scripts](#scripts) | command line | `scripts/` |

`docs/state-machines.md` draws the steps of every dialog, form and request named here. The verification commands are modes of `.agents/skills/verify-statements/scripts/drive.sh`.

## Portfolio

IBKR `CSPX` buys and sells in USD, the live `CSPX.L` price with a manual override, average cost, returns, and CSV import and export.

- **Page:** `features/portfolio/PortfolioPage.tsx`, with `features/portfolio/hooks/usePortfolioViewModel.ts`
- **Hooks:** `features/portfolio/hooks/usePrice.ts`, `features/portfolio/hooks/useAddTrade.ts`, `features/portfolio/hooks/useDeleteTrade.ts`, `features/portfolio/hooks/useImportTrades.ts`
- **Lib:** `features/portfolio/lib/calculations.ts` (returns, formatting), `features/portfolio/lib/trades.ts` (rounding, sell limit), `features/portfolio/lib/tradesCsv.ts`
- **State machines:** `features/portfolio/lib/addTradeMachine.ts`, `features/portfolio/lib/deleteTradeMachine.ts`, `features/portfolio/lib/importTradesMachine.ts`, `features/portfolio/lib/priceMachine.ts`, `features/portfolio/lib/priceOverrideMachine.ts`
- **Convex:** `convex/transactions.ts`, `convex/prices.ts`, `convex/lib/transactions.ts`
- **Tables:** `transactions`
- **Tests:** next to each lib file; `convex/mcp.test.ts` covers the shared trade logic, `convex/authActions.test.ts` the price action's sign-in check
- **Verify:** `portfolio`

## Spending

One month of credit card spending in SGD: outgoing, change from the month before, 12-month average, top category, fees, a chart by card, and the latest rows with a CSV export.

- **Page:** `features/statements/spending/SpendingPage.tsx`, with `features/statements/spending/useSpendingViewModel.ts`
- **Lib:** `features/statements/lib/spending.ts` (totals), `features/statements/lib/flags.ts`, `features/statements/lib/rowView.ts`, `features/statements/lib/format.ts`, `features/statements/lib/csv.ts`
- **Convex:** `convex/statements.ts` (`spendingDashboard`), `convex/lib/statements/flaggedRows.ts`, `convex/lib/statements/views.ts`
- **Tables:** `cards`, `statements`, `spendRows`
- **Tests:** next to each lib file, `convex/statements.test.ts`
- **Verify:** `spending`

## Statement transactions

Every outgoing row, 20 per page, with filters, sorting, category changes (one row, a merchant, or the ticked rows), excluding, dismissing flags, and a CSV export of the filtered rows. Picking a statement lists all its rows, payments and refunds too (marked excluded, never in the total), with its file name, period and totals, to check against the original.

- **Page:** `features/statements/transactions/StatementTransactionsPage.tsx`, with `features/statements/transactions/useStatementTransactionsViewModel.ts`
- **Hooks:** `features/statements/transactions/useTransactionFilters.ts` with `features/statements/transactions/filterState.ts` (filters, sort, page), `features/statements/transactions/useRowActions.ts` (ticked rows, changes)
- **State machines:** `features/statements/lib/bulkCategoryMachine.ts` (ticked rows)
- **Lib:** `features/statements/transactions/transactionsView.ts` (option lists, statement totals, CSV), and the same statement lib as Spending
- **Convex:** `convex/statements.ts` (`transactions`, `exportTransactions`, `setCategory`, `setExcluded`, `dismissFlag`), `convex/lib/statements/transactionFilters.ts`, `convex/lib/statements/editing.ts`, `convex/lib/statements/views.ts`
- **Tables:** `cards`, `statements`, `spendRows`, `merchantRules`
- **Tests:** `features/statements/transactions/transactionsView.test.ts`, `convex/statements.test.ts`, `convex/cards.test.ts` (sign-in and ownership checks)
- **Verify:** `transactions`

## Cards

The owner's credit cards and their display order. Statements can only be imported for these.

- **Page:** `features/statements/cards/CardsSettings.tsx`, with `features/statements/cards/useCardsViewModel.ts`
- **State machines:** `features/statements/lib/addCardMachine.ts`, `features/statements/lib/renameCardMachine.ts`
- **Convex:** `convex/cards.ts`, `convex/lib/cards.ts`
- **Tables:** `cards`
- **Tests:** `convex/cards.test.ts`
- **Verify:** `spending`

## MCP server and API keys

A stateless MCP server for agents: 11 tools (4 for trades, 7 for statements) and the `process_statements` prompt. The **AI access** dialog on `/dashboard` manages the keys. The tools are listed in `docs/mcp-tools.md`.

- **Request path:** `app/api/mcp/route.ts` forwards to `convex/http.ts`, which checks the key and registers the tools
- **Tools:** `features/mcp/lib/server.ts` (trades), `features/mcp/lib/statements.ts` (statements, prompt)
- **Dialog:** `features/mcp/ApiKeysDialog.tsx`, with `features/mcp/useApiKeysViewModel.ts` and `features/mcp/useCopy.ts`
- **State machines:** `features/mcp/lib/createKeyMachine.ts`, `features/mcp/lib/copyMachine.ts`
- **Lib:** `features/statements/lib/schema.ts` (import fields), `features/statements/lib/validate.ts` (import checks), `features/statements/lib/money.ts`, `lib/dates.ts`
- **Convex:** `convex/mcp.ts` (trades), `convex/statements.ts` (internal functions), `convex/lib/statements/importing.ts`, `convex/apiKeys.ts`, `convex/lib/apiKeys.ts`
- **Tables:** `apiKeys`, and every table except `users`
- **Tests:** `convex/mcp.test.ts`, `convex/statements.test.ts`, `features/statements/lib/validate.test.ts`
- **Verify:** `snapshot`, `statements` and `keys`; `.agents/skills/verify-cspx/` checks that bad keys are refused

## Sign-in

GitHub OAuth for one allowed account, with 5-day sessions in httpOnly cookies.

- **Page:** `app/sign-in/page.tsx`, `features/auth/LoginForm.tsx`, `features/auth/SignInButton.tsx`
- **Session:** `proxy.ts`, `features/auth/server/convexAuth.tsx`, `features/auth/server/serverAuth.ts`, `app/auth/signin/route.ts`, `app/auth/signout/route.ts`, `app/auth/refresh/route.ts`
- **Lib:** `features/auth/lib/githubSignInError.ts`
- **Convex:** `convex/auth.ts`, `convex/users.ts` (who may sign in), `convex/authErrors.ts`, `convex/lib/session.ts` (`requireUser`), `convex/auth.config.ts`, `convex/convex.config.ts`
- **Tables:** `users`
- **Tests:** `convex/users.test.ts`, `convex/authActions.test.ts`, `convex/testSignIn.test.ts`, `features/auth/lib/githubSignInError.test.ts`
- **Verify:** `.agents/skills/verify-cspx/`; `drive.sh` with no mode also proves the test sign-in is refused when its flag is off

## Passkeys

Signing in with a fingerprint, face or screen lock, next to GitHub. The owner adds, names and removes passkeys in Settings.

- **Page:** `app/(main)/dashboard/settings/passkeys/page.tsx`, `features/auth/passkeys/PasskeysSettings.tsx`, with `features/auth/passkeys/usePasskeysViewModel.ts`
- **Dialogs:** `features/auth/passkeys/AddPasskeyDialog.tsx`, `features/auth/passkeys/SignInAgainDialog.tsx`, `features/auth/passkeys/RemovePasskeyDialog.tsx`
- **Sign-in button:** `features/auth/passkeys/PasskeySignInButton.tsx`, with `features/auth/passkeys/usePasskeySignIn.ts`
- **Hooks:** `features/auth/passkeys/usePasskeySupport.ts` (whether this address and browser can use passkeys)
- **State machine:** `features/auth/lib/passkeysMachine.ts` (adding, removing, signing in again)
- **Lib:** `features/auth/lib/passkeyMessages.ts`
- **Convex:** `convex/passkeys.ts` (list, add, remove, start a sign-in), `convex/lib/passkeys.ts` (domain, origin, 10-minute limit), `convex/auth.ts`, `convex/users.ts` (`onPasskeySignIn`)
- **Tables:** in the `authPasskey` component
- **Tests:** `convex/passkeys.test.ts`, `features/auth/lib/passkeyMessages.test.ts`
- **Verify:** `passkeys`

## Shell and privacy

The sidebar, mobile sheet, page title, theme and user menu, and the eye button that hides every figure.

- **Layout:** `app/layout.tsx`, `app/(main)/layout.tsx`, `app/globals.css`
- **Shell:** `features/shell/AppSidebar.tsx`, `features/shell/NavUser.tsx`, `features/shell/PageTitle.tsx`, `features/shell/Providers.tsx`, `features/shell/navItems.ts`
- **Privacy:** `features/privacy/PrivacyContext.tsx`, `features/privacy/PrivacyButton.tsx`, `features/privacy/lib/mask.ts`
- **Shared:** `components/FormField.tsx`, `components/ui/`, `hooks/use-mobile.ts`, `hooks/useMachine.ts`, `hooks/useRequest.ts`, `hooks/useLastDefined.ts`, `lib/machine.ts`, `lib/requestMachine.ts`, `lib/downloadFile.ts`, `lib/errors.ts`, `lib/utils.ts`
- **Convex:** `convex/users.ts` (`viewer`)
- **Verify:** `portfolio`, `spending` and `transactions` include the sidebar, mobile menu, dark mode and privacy mode

## Scripts

- `scripts/backfill-sheet.ts` imported the owner's old spreadsheet once, through `features/statements/lib/sheet.ts` and `importStatement`. Tests: `features/statements/lib/sheet.test.ts`, `convex/sheetBackfill.test.ts`.
- `scripts/check-image-size.sh` fails if a diff adds or changes an image over 200 KB outside `public/`. Run it with `npm run check:images`.
