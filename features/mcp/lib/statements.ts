import type { FunctionArgs, FunctionReference, FunctionReturnType } from "convex/server";
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { internal } from "../../../convex/_generated/api";
import { statementRowSchema, statementSchema } from "../../statements/lib/schema";
import { addMonths } from "../../statements/lib/spending";
import { todayInAppTimeZone } from "../../../lib/dates";
import { errorResult, jsonResult, readOnlyResult } from "./server";

type S = typeof internal.statements;
type Bound<F extends FunctionReference<"query" | "mutation", "internal">> = (
  args: Omit<FunctionArgs<F>, "userId">,
) => Promise<FunctionReturnType<F>>;

/** The statement functions, bound to the key's user by the HTTP action (convex/http.ts). */
export type StatementsBackend = {
  canWrite: boolean;
  listCards: Bound<S["listCards"]>;
  listCategories: Bound<S["listCategories"]>;
  importStatement: Bound<S["importStatement"]>;
  replaceStatement: Bound<S["replaceStatement"]>;
  listStatements: Bound<S["listStatements"]>;
  getSpending: Bound<S["getSpending"]>;
  listSpendRows: Bound<S["listSpendRows"]>;
};

const month = statementSchema.shape.statementMonth;
const dryRun = z.boolean().optional().describe("Check everything and write nothing.");
const AMOUNTS = "Amounts are integer cents (SGD); + is money out.";

/** Business results ({ ok: false, error, ... }) pass through as JSON, marked as errors. */
function passThrough(result: Record<string, unknown>) {
  return result.ok === false ? { ...jsonResult(result), isError: true } : jsonResult(result);
}

async function run(fn: () => Promise<Record<string, unknown>>) {
  try {
    return passThrough(await fn());
  } catch (error) {
    return errorResult(error);
  }
}

const PROCESS_STATEMENTS = `Process my credit card statement PDFs into the tracker with these tools. For each PDF:

1. Compute the SHA-256 of the PDF file's bytes (64 lowercase hex characters). It identifies the file.
2. Call list_cards. Match the statement's card by issuer and the last 4 digits of the card number. If it isn't listed, skip that PDF and tell me: only I can add cards (Settings > Cards). Never invent a card.
3. Call list_categories. Give every row exactly one of the listed categories. Where a merchant rule matches the row's merchant (merchantKey is the description in upper case, without the " · branch" part, punctuation or trailing reference codes), use the rule's category. Payments and cashback: "Other". Refunds: the category of what was refunded.
4. Build the statement:
   - card: { issuer, last4 } exactly as list_cards shows them.
   - periodStart and periodEnd: the statement period as YYYY-MM-DD (at most 45 days). statementMonth: the YYYY-MM of periodEnd.
   - source: { kind: "pdf", sha256, filename }. filename is required: the PDF's own file name, so I can find it again.
   - rows, one per transaction line: txnDate (and postDate if printed) as YYYY-MM-DD; description as printed; amount as a decimal string with at most 2 decimals ("1642.35", "1,642.35", "-39.90"; no currency symbol, "CR" or brackets); kind: purchase, fee, interest, payment, refund or cashback. Purchases, fees and interest are positive; payments, refunds and cashback are negative. For a foreign-currency line, amount is the SGD charged and foreign is { currency: "USD", amountMinor: 31200 } (the foreign amount in minor units). Each txnDate must be between periodStart minus 7 days and periodEnd.
   - printedTotal: the signed total of the transactions listed on this statement, i.e. new charges minus payments and credits (the new balance minus the previous balance). Not the new balance and not the minimum payment. The row amounts must add up to it exactly.
5. Call import_statement with dryRun: true. Fix any error by re-reading the PDF, never by inventing or dropping rows:
   - invalid_amount: each listed amount has a bad format or the wrong sign for its kind.
   - total_mismatch: the rows add up to parsed instead of expected (both in cents); find the missing or misread lines worth diff.
   - period_mismatch or row_out_of_period: check the period and the dates.
   If you can't make the total match, stop and tell me the difference.
6. Call import_statement without dryRun. already_imported: this file is in already, nothing to do. statement_exists: another file for this card and month is in; if this PDF is the right statement, call replace_statement with the same fields and the full corrected rows (dryRun: true first).
7. Report per statement: card, month, the result, rows imported, and anything you couldn't fix.`;

export function registerStatementTools(server: McpServer, backend: StatementsBackend): void {
  server.registerTool(
    "list_cards",
    {
      title: "List cards",
      description:
        "The owner's credit cards (issuer, product, last4, label). Statements can only be imported for these.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(() => backend.listCards({})),
  );

  server.registerTool(
    "list_categories",
    {
      title: "List categories",
      description:
        "The fixed spending categories, plus the owner's merchant rules (merchantKey -> category). " +
        "Apply the rules yourself when categorising rows; the server stores the category you send.",
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => run(() => backend.listCategories({})),
  );

  server.registerTool(
    "import_statement",
    {
      title: "Import statement",
      description:
        "Import one card statement. Amounts are decimal strings, + for money out. Checks the rows add up " +
        "to printedTotal, the period and dates, and the card. Returns imported, already_imported (same sha256), " +
        "dry_run_ok, or an error code (unknown_card, statement_exists, invalid_amount, total_mismatch, " +
        "period_mismatch, row_out_of_period, invalid_payload). A failure writes nothing.",
      inputSchema: statementSchema.extend({ dryRun }),
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ dryRun, ...payload }) => {
      if (!backend.canWrite) return readOnlyResult("import statements");
      return run(() => backend.importStatement({ payload, dryRun }));
    },
  );

  server.registerTool(
    "replace_statement",
    {
      title: "Replace statement",
      description:
        "Replace all rows of an imported statement (found by card and statementMonth, and statementId if given) " +
        "with the full corrected rows, in one transaction. Same checks as import_statement, but no sha256 " +
        "duplicate check. Keeps the statement id; web edits on the old rows are dropped. Returns replaced or " +
        "dry_run_ok with rowsRemoved and rowsAdded, or an error code (statement_not_found, ...).",
      inputSchema: statementSchema.extend({ statementId: z.string().optional(), dryRun }),
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async ({ statementId, dryRun, ...payload }) => {
      if (!backend.canWrite) return readOnlyResult("replace statements");
      return run(() => backend.replaceStatement({ statementId, payload, dryRun }));
    },
  );

  server.registerTool(
    "list_statements",
    {
      title: "List statements",
      description:
        "For each card, which statement months from `from` to `to` (YYYY-MM, default the last 12 months) " +
        "are imported or missing.",
      inputSchema: z.object({ from: month.optional(), to: month.optional() }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ from, to }) => {
      const end = to ?? todayInAppTimeZone().slice(0, 7);
      return run(() => backend.listStatements({ from: from ?? addMonths(end, -11), to: end }));
    },
  );

  server.registerTool(
    "get_spending",
    {
      title: "Get spending",
      description:
        "Spending for a month (YYYY-MM): outgoing (purchases, fees and interest, not excluded), vs last month, " +
        `12-month average, by category and card, fees, and the number of flagged rows. ${AMOUNTS}`,
      inputSchema: z.object({ month }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ month }) => run(() => backend.getSpending({ month })),
  );

  server.registerTool(
    "list_spend_rows",
    {
      title: "List spend rows",
      description:
        "Statement rows, newest first, 50 per page, with their flags (fx_fee, new_merchant, price_up, " +
        `possible_duplicate). Pass nextCursor back as cursor for the next page. ${AMOUNTS}`,
      inputSchema: z.object({
        month: month.optional(),
        card: statementSchema.shape.card.optional(),
        category: statementRowSchema.shape.category.optional(),
        flaggedOnly: z.boolean().optional(),
        search: z.string().optional().describe("Case-insensitive text in the description."),
        cursor: z.string().optional(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) => run(() => backend.listSpendRows(args)),
  );

  server.registerPrompt(
    "process_statements",
    {
      title: "Process statements",
      description: "Steps for importing credit card statement PDFs with these tools.",
    },
    () => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text: PROCESS_STATEMENTS } }] }),
  );
}
