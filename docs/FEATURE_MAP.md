# Feature map

Reference map of every feature in CSPX Tracker to its routes, UI components, hooks, pure helpers, Convex functions, MCP tools, tests, and local verification skills.

## Quick index

| Feature | Routes | Convex modules | Hooks and lib | Tests | Verification skill |
| --- | --- | --- | --- | --- | --- |
| Authentication and session proxy | `/sign-in`, `/auth/signin`, `/auth/signout`, `/auth/refresh`, `proxy.ts` | `convex/auth.ts`, `convex/users.ts`, `convex/authErrors.ts`, `convex/lib/session.ts` | `features/auth/server/convexAuth.tsx`, `features/auth/server/serverAuth.ts`, `features/auth/lib/githubSignInError.ts` | `convex/users.test.ts`, `convex/authActions.test.ts`, `convex/testSignIn.test.ts`, `features/auth/lib/githubSignInError.test.ts` | `.agents/skills/verify-cspx/` |
| CSPX portfolio dashboard and trades | `/dashboard` | `convex/transactions.ts`, `convex/prices.ts`, `convex/lib/transactions.ts` | `features/portfolio/hooks/useMetrics.ts`, `features/portfolio/hooks/usePrice.ts`, `features/portfolio/lib/calculations.ts`, `features/portfolio/lib/trades.ts`, `features/portfolio/lib/tradesCsv.ts` | `convex/authActions.test.ts` | `.agents/skills/verify-statements/` |
| Credit card settings | `/dashboard/settings/cards` | `convex/cards.ts`, `convex/lib/cards.ts` | `features/statements/cards/useCardsViewModel.ts`, `features/statements/lib/schema.ts` | `convex/cards.test.ts` | `.agents/skills/verify-statements/` |
| Statement spending dashboard | `/dashboard/spending` | `convex/statements.ts` (`spendingDashboard`) | `features/statements/spending/useSpendingViewModel.ts`, `features/statements/lib/spending.ts`, `features/statements/lib/flags.ts`, `features/statements/lib/format.ts`, `features/statements/lib/money.ts` | `convex/statements.test.ts`, `features/statements/lib/spending.test.ts`, `features/statements/lib/flags.test.ts`, `features/statements/lib/format.test.ts`, `features/statements/lib/money.test.ts` | `.agents/skills/verify-statements/` (`drive.sh spending`) |
| Statement transactions and export | `/dashboard/transactions` | `convex/statements.ts` (`transactions`, `exportTransactions`, `setCategory`, `setExcluded`, `dismissFlag`) | `features/statements/transactions/useStatementTransactionsViewModel.ts`, `features/statements/lib/csv.ts`, `features/statements/lib/flags.ts`, `features/statements/lib/format.ts` | `convex/statements.test.ts` | `.agents/skills/verify-statements/` (`drive.sh transactions`) |
| MCP server and API keys | `/api/mcp`, Convex `/mcp` | `convex/http.ts`, `convex/apiKeys.ts`, `convex/mcp.ts`, `convex/statements.ts`, `convex/lib/apiKeys.ts` | `features/mcp/lib/server.ts`, `features/mcp/lib/statements.ts`, `lib/dates.ts`, `features/statements/lib/validate.ts`, `features/statements/lib/schema.ts` | `convex/mcp.test.ts`, `convex/statements.test.ts`, `features/statements/lib/validate.test.ts` | `.agents/skills/verify-cspx/`, `.agents/skills/verify-statements/` (`drive.sh snapshot`, `drive.sh statements`, `drive.sh keys`) |
| App shell, navigation, and privacy mode | `app/(main)/layout.tsx` | `convex/users.ts` (`viewer`) | `features/privacy/PrivacyContext.tsx`, `hooks/use-mobile.ts`, `features/shell/navItems.ts` | None | `.agents/skills/verify-statements/` |
| Sheet backfill script | CLI only (`scripts/backfill-sheet.ts`) | `convex/statements.ts` (`importStatement`) | `features/statements/lib/sheet.ts`, `features/statements/lib/sheet.fixture.ts` | `convex/sheetBackfill.test.ts`, `features/statements/lib/sheet.test.ts` | None |

## 1. Authentication and session proxy

Single-user GitHub OAuth via `@convex-dev/auth` v2, restricted to `ALLOWED_GITHUB_LOGIN`. Sessions last 5 days and are stored in httpOnly cookies via Next.js route handlers.

- **Routes and middleware:** `proxy.ts`, `app/sign-in/page.tsx`, `app/auth/signin/route.ts`, `app/auth/signout/route.ts`, `app/auth/refresh/route.ts`
- **UI:** `features/auth/LoginForm.tsx`, `features/auth/SignInButton.tsx`, `features/shell/Providers.tsx`
- **Lib:** `features/auth/server/convexAuth.tsx`, `features/auth/server/serverAuth.ts`, `features/auth/lib/githubSignInError.ts`
- **Convex:** `convex/auth.ts` (`signOut`, `refreshSession`, `isAuthenticated`, `startSignInWithGithub`, `completeSignInWithGithub`, `signInWithUsernamePassword`), `convex/users.ts` (`viewer`, `createUser`, `onSignIn`, `createTestUser`, `onTestSignIn`, `seedTestUser`), `convex/authErrors.ts`, `convex/lib/session.ts` (`requireUser`), `convex/auth.config.ts`, `convex/convex.config.ts`
- **Tables:** `users`
- **Tests:** `convex/users.test.ts`, `convex/authActions.test.ts`, `convex/testSignIn.test.ts`, `features/auth/lib/githubSignInError.test.ts`
- **Verification:** `.agents/skills/verify-cspx/` (signed-out redirect, GitHub authorize redirect, `POST /auth/refresh`) and `.agents/skills/verify-statements/` (local `TEST_SIGNIN_ENABLED=1` sign-in and flag-off refusal)

## 2. CSPX portfolio dashboard and trades

Tracks IBKR `CSPX` buy and sell trades in USD, live `CSPX.L` price from Yahoo Finance, FIFO cost basis, portfolio return metrics, and CSV import and export.

- **Route:** `app/(main)/dashboard/page.tsx`
- **UI:** `features/portfolio/components/DashboardShell.tsx`, `features/portfolio/components/PriceCard.tsx`, `features/portfolio/components/PrimaryMetricsCard.tsx`, `features/portfolio/components/SecondaryMetricsGrid.tsx`, `features/portfolio/components/SummaryMetric.tsx`, `features/portfolio/components/TransactionTable.tsx`, `features/portfolio/components/TransactionRow.tsx`, `features/portfolio/components/AddTransactionSheet.tsx`, `features/portfolio/components/DeleteConfirmDialog.tsx`, `features/portfolio/components/ImportDialog.tsx`, `features/portfolio/components/ExportButton.tsx`
- **Hooks and lib:** `features/portfolio/hooks/useMetrics.ts`, `features/portfolio/hooks/usePrice.ts`, `features/portfolio/lib/calculations.ts`, `features/portfolio/lib/trades.ts`, `features/portfolio/lib/tradesCsv.ts`
- **Convex:** `convex/transactions.ts` (`listTransactions`, `getPortfolioSummary`, `addBuyTransaction`, `addSellTransaction`, `deleteTransaction`, `importTransactions`), `convex/prices.ts` (`fetchCspxPrice`, `cspxPrice`), `convex/lib/transactions.ts` (`deriveTradeFields`, `assertValidTradeInput`, `insertTrade`, `summarisePortfolio`, `listUserTransactions`)
- **Tables:** `transactions`
- **Tests:** `convex/authActions.test.ts` (price action auth gate). `features/portfolio/lib/calculations.ts`, `features/portfolio/lib/trades.ts`, and `features/portfolio/lib/tradesCsv.ts` have no unit tests yet.
- **Verification:** `.agents/skills/verify-statements/` (`drive.sh` and `drive.sh spending`)

## 3. Credit card settings

Owner-managed list of credit cards (issuer, product, last 4 digits, label, display order). Statements can only be imported for cards registered here. Cards cannot be deleted.

- **Route:** `app/(main)/dashboard/settings/cards/page.tsx`
- **UI:** `features/statements/cards/CardsSettings.tsx`
- **Hooks and lib:** `features/statements/cards/useCardsViewModel.ts`, `features/statements/lib/schema.ts`
- **Convex:** `convex/cards.ts` (`listCards`, `addCard`, `renameCard`, `moveCard`), `convex/lib/cards.ts` (`userCards`)
- **Tables:** `cards`
- **Tests:** `convex/cards.test.ts`
- **Verification:** `.agents/skills/verify-statements/` (`drive.sh spending`)

## 4. Statement spending dashboard

Monthly credit card spending overview in SGD. Includes outgoing totals, month-over-month delta, 12-month average, stacked area trend chart (`12m`, `6m`, `YTD`), category and card breakdowns, fee totals, and flagged row summaries.

- **Route:** `app/(main)/dashboard/spending/page.tsx`
- **UI:** `features/statements/spending/SpendingPage.tsx`, `features/statements/components/FlagPill.tsx`
- **Hooks and lib:** `features/statements/spending/useSpendingViewModel.ts`, `features/statements/lib/spending.ts`, `features/statements/lib/flags.ts`, `features/statements/lib/format.ts`, `features/statements/lib/money.ts`, `features/statements/lib/schema.ts`
- **Convex:** `convex/statements.ts` (`spendingDashboard`)
- **Tables:** `cards`, `statements`, `spendRows`
- **Tests:** `convex/statements.test.ts`, `features/statements/lib/spending.test.ts`, `features/statements/lib/flags.test.ts`, `features/statements/lib/format.test.ts`, `features/statements/lib/money.test.ts`
- **Verification:** `.agents/skills/verify-statements/` (`drive.sh spending`)

## 5. Statement transactions and CSV export

Paginated list (20 rows per page) of imported credit card statement rows with filtering, sorting, inline category editing, optional merchant rule creation, row exclusion, flag dismissal, bulk re-categorisation, and filtered CSV export. Picking a statement lists all its rows (payments and refunds too) with its file name, period, and imported and printed totals, to check against the original.

- **Route:** `app/(main)/dashboard/transactions/page.tsx`
- **UI:** `features/statements/transactions/StatementTransactionsPage.tsx`, `features/statements/components/FlagPill.tsx`
- **Hooks and lib:** `features/statements/transactions/useStatementTransactionsViewModel.ts`, `features/statements/lib/csv.ts`, `features/statements/lib/flags.ts`, `features/statements/lib/format.ts`, `features/statements/lib/money.ts`
- **Convex:** `convex/statements.ts` (`transactions`, `exportTransactions`, `setCategory`, `setExcluded`, `dismissFlag`)
- **Tables:** `cards`, `statements`, `spendRows`, `merchantRules`
- **Tests:** `convex/statements.test.ts`
- **Verification:** `.agents/skills/verify-statements/` (`drive.sh transactions`)

## 6. MCP server and API keys

Stateless Streamable HTTP MCP server exposing 11 tools (4 CSPX, 7 statement) and the `process_statements` prompt. Clients authenticate with scoped personal API keys (`read` or `write`) managed in the dashboard's **AI access** dialog.

- **Routes:** `app/api/mcp/route.ts` (proxy to Convex), `convex/http.ts` (`/mcp` HTTP action)
- **UI:** `features/mcp/ApiKeysDialog.tsx`
- **Lib:** `features/mcp/lib/server.ts`, `features/mcp/lib/statements.ts`, `lib/dates.ts`, `features/statements/lib/validate.ts`, `features/statements/lib/schema.ts`
- **Convex:** `convex/apiKeys.ts` (`createApiKey`, `storeApiKey`, `listApiKeys`, `revokeApiKey`, `authenticate`), `convex/lib/apiKeys.ts`, `convex/mcp.ts` (`addPurchase`, `listTransactions`, `getPortfolioSummary`), `convex/statements.ts` (`importStatement`, `replaceStatement`, `listCards`, `listCategories`, `listStatements`, `getSpending`, `listSpendRows`)
- **Tables:** `apiKeys`, `transactions`, `cards`, `statements`, `spendRows`, `merchantRules`
- **Generated docs:** `docs/mcp-tools.md` (regenerate with `npm run docs:mcp`)
- **Tests:** `convex/mcp.test.ts`, `convex/statements.test.ts`, `features/statements/lib/validate.test.ts`
- **Verification:** `.agents/skills/verify-cspx/` (401 and 200 key checks) and `.agents/skills/verify-statements/` (`drive.sh snapshot`, `drive.sh statements`, `drive.sh keys`)

## 7. App shell, navigation, and privacy mode

Shared authenticated layout with desktop sidebar, mobile navigation sheet, top header title, theme toggle, user menu, and privacy mode (masks monetary figures across pages).

- **Routes and layout:** `app/layout.tsx`, `app/(main)/layout.tsx`, `app/globals.css`
- **UI:** `features/shell/AppSidebar.tsx`, `features/shell/PageTitle.tsx`, `features/shell/navItems.ts`, `features/shell/NavUser.tsx`, `components/ui/`
- **State and hooks:** `features/privacy/PrivacyContext.tsx`, `hooks/use-mobile.ts`
- **Convex:** `convex/users.ts` (`viewer`)
- **Verification:** `.agents/skills/verify-statements/` (desktop expanded/collapsed sidebar, 390 px mobile sheet, dark mode, privacy eye)

## 8. Scripts and repo utilities

- `scripts/backfill-sheet.ts` is a one-time importer that parses a historical spreadsheet via `features/statements/lib/sheet.ts` and imports statements through `convex/statements.ts`. Covered by `convex/sheetBackfill.test.ts` and `features/statements/lib/sheet.test.ts`.
- `scripts/check-image-size.sh` fails if a diff adds or changes an image over 200 KB outside `public/`. Run with `npm run check:images`.
