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
npm run check          # Types, ESLint, formatting and tests at the same time. Run before every commit
npm run format         # Format with Prettier (120 columns)
npm run build          # Production build
npm run docs:mcp       # Regenerate docs/mcp-tools.md from registered MCP tools
npm run docs:machines  # Regenerate docs/state-machines.md from the state machines
npm run check:images   # Check staged image sizes outside public/ (200 KB limit)
npm run deploy:convex  # Push convex/ to production
```

`npm run check` runs `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test`.

## What this is

CSPX Tracker is a personal portfolio and credit card spending tracker. It is a single-user app gated by GitHub OAuth with an email allowlist, with passkeys as a second way in.

Stack: Next.js 16 (App Router), Convex backend, shadcn/ui, Tailwind CSS 4.

## Where code lives

```
app/            routes only; each page.tsx renders one feature page
features/       the web app, one folder per feature
  portfolio/    CSPX trades, price and returns (/dashboard)
  statements/   credit card statements: spending/, transactions/, cards/ (one folder per page)
  mcp/          AI access dialog, and the MCP tools in lib/
  auth/         sign-in, passkeys/, and the session in server/
  shell/        sidebar, page title, providers
  privacy/      the eye button that hides figures
components/     shared by features: ui/ is shadcn, plus FormField
convex/         backend: registered functions, with their logic in convex/lib/
lib/            small pure helpers shared by everything, and machine.ts for state machines
hooks/          shared by features: useMachine, useRequest, useLastDefined
docs/           FEATURE_MAP.md lists the files behind each feature, state-machines.md draws every state machine
```

`docs/FEATURE_MAP.md` maps each feature to its routes, code, Convex functions, tables, tests and verification.

### Rules

ESLint enforces the first four.

- `convex/`, `lib/` and `features/*/lib/` may import from `features/` only through `features/*/lib/`. Convex bundles that code, so files there also use relative imports, not `@/`.
- `lib/` and `features/*/lib/` are plain functions: no React, no `components/`, no `hooks/`.
- In `portfolio`, `statements` and `mcp`, components (`.tsx`) don't import `convex/react`. Queries, mutations and form state live in a `use*.ts` hook next to them.
- No `useState(true)` or `useState(false)` in `features/`: a step in a flow belongs in a state machine (below). A plain setting, such as a checkbox, may disable the rule with a reason.
- A page has one `use*ViewModel` hook that returns text ready to show. Its components take only the part they need, for example `SpendingView["kpis"]`, not the whole view model.
- Components are `PascalCase.tsx`, hooks `useX.ts`, everything else `camelCase.ts`. `components/ui/` and `hooks/use-mobile.ts` keep their shadcn names.
- Tests sit next to the file they test. Convex function tests are in `convex/`.
- Next.js 16 uses `proxy.ts` at the project root as the middleware entry point. Do not add `middleware.ts`.
- Import Convex functions from `convex/_generated/api`. Don't rename a registered function: the web app, the backfill script and the verify skills call them by name, and the web app and Convex can deploy at different times.

### State machines

Anything with steps (a dialog, a form that saves, a request that can fail) is a state machine, not a set of `open`, `saving` and `error` values. `docs/state-machines.md` draws each one. Read it before you change a flow.

- A machine is a table in `features/*/lib/<name>Machine.ts`: for each state, the events it accepts and the state each leads to. Its types and `transition` are in `lib/machine.ts`. No React, no requests.
- An event that isn't listed is refused and changes nothing. A handler returns `null` to refuse one because of its data.
- Data lives in the state it belongs to: an error is part of `editing`, not a value beside it.
- A hook runs it with `hooks/useMachine.ts`. `send` returns whether the event was accepted, so start a request with `if (!send({ type: "submitted" })) return;`. The second of two quick clicks stops there.
- While something is being saved, the dialog can't be closed, so its error is never lost. If a state can be left with a request still running, give the request an id with `newRequestId` and refuse other ids, as `features/auth/lib/passkeysMachine.ts` does.
- A button with nothing to fill in uses `hooks/useRequest.ts`.
- A page that loads returns `status: "loading" | "empty" | "ready"`. Loading is never shown as empty. `hooks/useLastDefined.ts` keeps the last result on screen while the next one loads.

To add or change one: edit the table, give `docs/stateMachines.test.ts` a sample of each event, run `npm run docs:machines`, and test the rules that matter next to the machine.

### Words

| Word | Meaning |
| --- | --- |
| trade | A CSPX buy or sell, in USD. Stored in the `transactions` table; the `/dashboard` page calls it a transaction |
| statement row | One line of a credit card statement, in SGD cents. Stored in `spendRows`; the `/dashboard/transactions` page calls it a transaction |
| outgoing | Purchases, fees and interest that aren't excluded. Payments, refunds and cashback never count |
| excluded | A row left out of every total: by the owner, or because it is a payment, refund or cashback. It stays in the list. Stored only for the owner's choice; `isOutgoing` decides |
| flag | A reason to look at a row (`fx_fee`, `new_merchant`, `price_up`, `possible_duplicate`). Worked out on read, never stored; only dismissals are |
| merchant key | A description cleaned up so rows from one merchant match |
| merchant rule | The category an agent should use for a merchant key on later imports |

### Where do I change…

| To change | Go to |
| --- | --- |
| Returns, average cost, USD formatting | `features/portfolio/lib/calculations.ts` |
| Unit rounding, the sell limit | `features/portfolio/lib/trades.ts` |
| Trade CSV columns or checks | `features/portfolio/lib/tradesCsv.ts` |
| Statement categories, row kinds, flags, import fields | `features/statements/lib/schema.ts` |
| When a row gets a flag | `features/statements/lib/flags.ts` |
| Checks on an imported statement | `features/statements/lib/validate.ts`, `convex/lib/statements/importing.ts` |
| What counts as spending | `features/statements/lib/spending.ts` |
| Filters and sorting on the Transactions page | `convex/lib/statements/transactionFilters.ts`, `features/statements/transactions/useTransactionFilters.ts` |
| An MCP tool or the `process_statements` prompt | `features/mcp/lib/server.ts` (trades), `features/mcp/lib/statements.ts`, then `npm run docs:mcp` |
| When adding or removing a passkey needs a new sign-in | `convex/passkeys.ts`, `convex/lib/passkeys.ts` |
| Sidebar links and page titles | `features/shell/navItems.ts` |
| What hidden figures look like | `features/privacy/lib/mask.ts` |
| What a dialog or form does next | its `*Machine.ts`, listed in `docs/state-machines.md`, then `npm run docs:machines` |
| Tables and indexes | `convex/schema.ts` |

## How it works

1. All backend logic lives in `convex/`. Queries, mutations, and actions run serverless on Convex.
2. The dashboard loads trades and their totals from `convex/transactions.ts` and the live `CSPX.L` price from `convex/prices.ts` (Yahoo Finance), then works out returns in the browser. Cost is the average cost of the units held.
3. Agents import credit card statements over MCP into `convex/statements.ts`. The web app has no import screen; it shows them on `/dashboard/spending` and `/dashboard/transactions`.
4. Cards are added only on `/dashboard/settings/cards`. Statements point at cards, so there is no delete.

### Auth

GitHub OAuth runs through `@convex-dev/auth` v2. `convex/auth.ts` wires `setupGithub`, and `convex/convex.config.ts` mounts the auth and GitHub components. Access is restricted to one account. `onSignIn` in `convex/users.ts` accepts only a verified GitHub email equal to `ALLOWED_GITHUB_LOGIN`. Sessions last 5 days. `proxy.ts` redirects unauthenticated visitors from `/dashboard` to `/sign-in`.

Convex functions get the signed-in user from `requireUser` (or `requireUserInAction`) in `convex/lib/session.ts`.

Passkeys (`convex/passkeys.ts`) sign in the existing owner and never create a user.

- `onPasskeySignIn` checks the stored email against `ALLOWED_GITHUB_LOGIN` at every sign-in.
- Adding or removing one needs a session less than 10 minutes old. Signing in again for that ends the replaced session 5 minutes later. Ending it at once would sign out every open tab, new session included.
- `PASSKEY_RP_ID` and `PASSKEY_ORIGIN` set the one address where passkeys work. Without them it is `http://localhost:3000`. On any other address the button is hidden. Changing `PASSKEY_RP_ID` makes every existing passkey stop working.
- Convex Auth can't add a first passkey to a GitHub user, so `convex/passkeys.ts` calls the passkey component directly. `@convex-dev/auth` is pinned to an exact version for this. Run the `passkeys` drive after an upgrade.
- After a sign-in while already signed in, the Convex connection keeps the old session until the page reloads.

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

## Verify a change in the real app

- `.agents/skills/verify-cspx/` proves signed-out redirects, GitHub OAuth handoff, `POST /auth/refresh`, and `/api/mcp` key checks against a local anonymous Convex backend.
- `.agents/skills/verify-statements/` proves signed-in pages, the sidebar, mobile sheet, the CSPX dashboard, spending and transactions pages, cards settings, passkeys (`drive.sh passkeys`), and MCP SDK flows using the local test sign-in flag. For a refactor, `drive.sh all` before and after, then `drive.sh compare`, shows whether any page, CSV or MCP result changed.
