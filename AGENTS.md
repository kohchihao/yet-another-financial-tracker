<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes. APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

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
npm test               # Run Vitest unit and convex-test suites
npm run docs:mcp       # Regenerate docs/mcp-tools.md from registered MCP tools
npm run check:images   # Check staged image sizes outside public/ (200 KB limit)
npm run deploy:convex  # Push convex/ to production
```

## Architecture

CSPX Tracker is a personal portfolio and credit card spending tracker. It is a single-user app gated by GitHub OAuth with an email allowlist.

Stack: Next.js 16 (App Router), Convex backend, shadcn/ui, Tailwind CSS 4.

For a feature-by-feature map of routes, components, hooks, Convex functions, MCP tools, and tests, read `docs/FEATURE_MAP.md`.

### Data flow

1. All backend logic lives in `convex/`. Queries, mutations, and actions run serverless on Convex.
2. `convex/transactions.ts` handles CSPX trade CRUD. `convex/prices.ts` fetches the live `CSPX.L` price via `yahoo-finance2`.
3. Portfolio metrics derive client-side in `features/portfolio/hooks/useMetrics.ts` using helpers in `features/portfolio/lib/calculations.ts` and `features/portfolio/lib/trades.ts`.
4. `features/portfolio/hooks/usePrice.ts` manages the live price by calling `fetchCspxPrice`.
5. Credit card statements are imported over MCP into `convex/statements.ts` and displayed on `/dashboard/spending` and `/dashboard/transactions`.

### Auth

GitHub OAuth runs through `@convex-dev/auth` v2. `convex/auth.ts` wires `setupGithub`, and `convex/convex.config.ts` mounts the auth and GitHub components. Access is restricted to one account. `onSignIn` in `convex/users.ts` accepts only a verified GitHub email equal to `ALLOWED_GITHUB_LOGIN`. Sessions last 5 days. `proxy.ts` redirects unauthenticated visitors from `/dashboard` to `/sign-in`.

A test-only username and password sign-in (`signInWithUsernamePassword`, no sign-up) exists for local verification. Convex refuses it unless the deployment env var `TEST_SIGNIN_ENABLED` is `"1"`, which only `.agents/skills/verify-statements/scripts/launch.sh` sets on a local anonymous deployment. It admits only the seeded `verify-statements` user. Never set `TEST_SIGNIN_ENABLED` on a cloud deployment.

### MCP server

The MCP server uses Streamable HTTP (stateless) as a Convex HTTP action at `/mcp` in `convex/http.ts`. `app/api/mcp/route.ts` forwards requests to it so clients connect to `/api/mcp`.

- CSPX tools live in `features/mcp/lib/server.ts`, backed by internal functions in `convex/mcp.ts`.
- Statement tools and the `process_statements` prompt live in `features/mcp/lib/statements.ts`, backed by internal functions in `convex/statements.ts`.
- `docs/mcp-tools.md` is generated from the registered tools and prompt by `npm run docs:mcp`. A test in `convex/mcp.test.ts` fails when it is out of date.
- The server never applies merchant rules on import or replace. Agents read them from `list_categories`.

MCP clients authenticate with personal API keys (`Authorization: Bearer yaft_…`), created and revoked from the **AI access** dialog. Only a SHA-256 hash of each key is stored in the `apiKeys` table. The HTTP action hashes the bearer key and resolves it with internal `apiKeys.authenticate`. The raw key is never passed as a Convex function argument, and `convex/mcp.ts` functions are internal and take the resolved `userId`. Keys have scope `read` or `write` (missing scope means `write`). Read keys cannot call `add_purchase`, `import_statement`, or `replace_statement`. Shared trade logic lives in `convex/lib/transactions.ts` and is used by both the UI mutations and MCP.

Connect a client, for example Claude Code:

```bash
claude mcp add --transport http cspx-tracker https://<host>/api/mcp --header "Authorization: Bearer yaft_…"
```

### Schema

All tables are defined in `convex/schema.ts`:

- `users` stores optional `name`, `email`, and `image`, written by `onSignIn`. v2 `createUser` inserts an empty row.
- `transactions` stores CSPX trades (`userId`, `type`, `date`, `priceUSD`, `units`, `transactionCostUSD`, `investedCapitalUSD`, `totalCapitalOutputUSD`, `createdAt`). Indexed by `by_userId` and `by_userId_date`.
- `apiKeys` stores hashed MCP keys (`userId`, `name`, `hashedKey`, `prefix`, `scope?`, `createdAt`, `lastUsedAt?`, `revokedAt?`). Indexed by `by_hashedKey` and `by_userId`.
- `cards` stores owner credit cards (`userId`, `issuer`, `product`, `last4`, `label`, `sortOrder`). Indexed by `by_userId_and_issuer_and_last4`. Added only on `/dashboard/settings/cards` (`convex/cards.ts`, session auth, no delete).
- `statements` stores one imported statement per card per month (`userId`, `cardId`, `statementMonth`, `periodStart`, `periodEnd`, `printedTotalCents`, `source`, `rowCount`, `importedAt`, `replacedAt?`, `importedByKeyId?`). Indexed by `by_userId_and_cardId_and_statementMonth` and `by_userId_and_source_sha256`.
- `spendRows` stores statement transaction rows (`userId`, `statementId`, `cardId`, `txnDate`, `postDate?`, `description`, `merchantKey`, `amountCents`, `kind`, `foreign`, `category`, `excluded`, `dismissedFlags`). Flags are derived on read. Indexed by `by_statementId`, `by_userId_and_txnDate`, and `by_userId_and_merchantKey`.
- `merchantRules` stores per-merchant category overrides (`userId`, `merchantKey`, `category`). Indexed by `by_userId_and_merchantKey`.

### Key conventions

- Import Convex functions from `convex/_generated/api`.
- Components are split into `components/dashboard/`, `components/transactions/`, `components/csv/`, `components/statements/`, `components/mcp/`, `components/auth/`, and `components/ui/`.
- Statement pages keep logic in `hooks/use*ViewModel.ts` (Convex queries, formatting, chart data, CSV) and components only render. Navigation lives in `features/shell/navItems.ts`. The web app has no statement import UI because agents import statements over MCP.
- Path alias `@/*` maps to the project root.
- Next.js 16 uses `proxy.ts` at the project root as the middleware entry point. Do not add `middleware.ts`.

### Local verification skills

- `.agents/skills/verify-cspx/` proves signed-out redirects, GitHub OAuth handoff, `POST /auth/refresh`, and `/api/mcp` key checks against a local anonymous Convex backend.
- `.agents/skills/verify-statements/` proves signed-in pages, the sidebar, mobile sheet, spending and transactions pages, cards settings, and MCP SDK flows using the local test sign-in flag.
