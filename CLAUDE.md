# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

<!-- convex-ai-start -->
This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read `convex/_generated/ai/guidelines.md` first** for important guidelines on how to correctly use Convex APIs and patterns. The file contains rules that override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running `npx convex ai-files install`.
<!-- convex-ai-end -->

## Commands

```bash
npm run dev            # Start Convex (watch mode) and Next.js dev servers together
npm run dev:backend    # Convex dev only
npm run dev:frontend   # Next.js dev only
npm run build          # Production build
npm run lint           # Run ESLint
npm run deploy:convex  # Push convex/ to production
```

## Architecture

**CSPX Tracker** is a personal portfolio tracker for IBKR CSPX investments. Single-user app gated by GitHub OAuth with an email allowlist.

**Stack:** Next.js 16 (App Router) + Convex backend + shadcn/ui + Tailwind CSS 4

### Data Flow

1. All backend logic lives in `convex/` — queries, mutations, and actions run serverless on Convex
2. `convex/transactions.ts` contains all CRUD for transactions; `convex/prices.ts` fetches live CSPX.L price via yahoo-finance2
3. Portfolio metrics are derived **client-side** in `hooks/useMetrics.ts` using helpers from `lib/calculations.ts` and `lib/fifo.ts`
4. Real-time price is managed by `hooks/usePrice.ts`, which calls the `fetchCspxPrice` Convex action

### Auth

GitHub OAuth via `@convex-dev/auth` v2. `convex/auth.ts` wires `setupGithub`; the auth and GitHub components are mounted in `convex/convex.config.ts`. Access is restricted to one account: `onSignIn` in `convex/users.ts` accepts only a verified GitHub email equal to `ALLOWED_GITHUB_LOGIN`. Sessions last 5 days. Unauthenticated users are redirected to `/sign-in`.

A test-only username/password sign-in (`signInWithUsernamePassword`, no sign-up) exists for local verification. Convex refuses it unless the deployment env var `TEST_SIGNIN_ENABLED` is `"1"`, which only `.agents/skills/verify-statements/scripts/launch.sh` sets, on a local anonymous deployment; it then admits only the seeded `verify-statements` user. Never set it on a cloud deployment.

### MCP server

The MCP server (Streamable HTTP, stateless) runs as a Convex HTTP action at `/mcp` in `convex/http.ts`; `app/api/mcp/route.ts` only forwards to it, so clients use `/api/mcp`. Tools are defined in `lib/mcp/server.ts`:

- `add_purchase` — records a BUY (rejects future dates and identical retries within 60s unless `allowDuplicate`)
- `list_transactions` — all BUYs and SELLs, latest first, with a totals summary
- `list_recent_transactions` — same, limited to the last N months (default 6, Singapore time)
- `get_portfolio_summary` — net units, invested capital, total capital output, fees and average cost, plus market value and returns at the live CSPX.L price (or a given `priceUSD`)

Statement tools and the `process_statements` prompt are in `lib/mcp/statements.ts`, backed by internal functions in `convex/statements.ts`: `list_cards`, `list_categories`, `import_statement`, `replace_statement` (write), `list_statements`, `get_spending`, `list_spend_rows`. `docs/mcp-tools.md` is generated from the registered tools and prompt by `npm run docs:mcp`; a test fails when it is out of date. Cards are added only by the owner on `/dashboard/settings/cards` (`convex/cards.ts`, session auth, no delete); `/dashboard/spending` reads `statements.spendingDashboard`; `/dashboard/transactions` reads `statements.transactions` (20 per page) and `exportTransactions`, and edits rows with `setCategory` (optionally saving a merchant rule and re-categorising that merchant's rows), `setExcluded` and `dismissFlag`, all session auth. The server never applies merchant rules on import or replace; agents read them from `list_categories`.

MCP clients have no Convex Auth session, so they authenticate with personal API keys (`Authorization: Bearer yaft_…`), created and revoked from the dashboard's "AI access" dialog. Only a SHA-256 hash of each key is stored (`apiKeys` table). The HTTP action reads the bearer key, hashes it and resolves it with the internal `apiKeys.authenticate`; the raw key is never a Convex function argument, and the functions in `convex/mcp.ts` are internal and take the resolved `userId`. Keys are `read` or `write` (no scope = write); read keys can't call `add_purchase`, `import_statement` or `replace_statement`. Shared trade logic (derived fields, validation, listing) lives in `convex/lib/transactions.ts` and is used by both the UI mutations and MCP.

Connect a client, e.g. Claude Code:

```bash
claude mcp add --transport http cspx-tracker https://<host>/api/mcp --header "Authorization: Bearer yaft_…"
```

### Schema

The `users` table stores optional `name`, `email`, and `image`, written by `onSignIn`. v2 `createUser` inserts an empty row.

The `transactions` table stores: `userId`, `type` (BUY/SELL), `date`, `priceUSD`, `units`, `transactionCostUSD`, `investedCapitalUSD`, `totalCapitalOutputUSD`, `createdAt`. Indexed by `by_userId` and `by_userId_date`.

The `apiKeys` table stores: `userId`, `name`, `hashedKey`, `prefix`, `scope?`, `createdAt`, `lastUsedAt?`, `revokedAt?`. Indexed by `by_hashedKey` and `by_userId`.

### Key Conventions

- Convex functions in `convex/` export via `api` object — always import from `convex/_generated/api`
- Components are split into `components/dashboard/`, `components/transactions/`, `components/csv/`, `components/statements/` (Spending page, Settings > Cards), and `components/ui/` (shadcn primitives)
- Statement pages keep logic in `hooks/use*ViewModel.ts` (Convex queries with the signed-in session, formatting, chart data, CSV) and components only render. Navigation is `components/nav-items.ts`; the web has no statement import UI (agents import over MCP)
- Path alias `@/*` maps to the project root
- **Middleware:** Next.js 16 uses `proxy.ts` (project root) as the middleware entry point — `middleware.ts` is deprecated and must not be used
