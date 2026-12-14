import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { api } from "@/convex/_generated/api";
import { getConvex } from "./convex";
import { errorResult, jsonResult, requireApiKey } from "./result";

/**
 * Statement spending tools on /api/mcp. Same yaft_ key as the CSPX tools.
 * Each tool passes the raw key to a function in convex/spending/mcp.ts,
 * which resolves the user server-side.
 *
 * Not offered, on purpose: deleting statements or rows, changing or
 * deleting rules, creating or changing categories. suggest_rule saves a
 * suggestion that Marcus approves on the site.
 */

const money = z
  .string()
  .regex(/^-?\d{1,3}(,?\d{3})*(\.\d{1,2})?$/, "Use the amount as printed, e.g. 1,234.50")
  .describe("SGD amount as printed. Positive = money out. Negative = money in.");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const isoMonth = z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM");

const txnType = z.enum(["purchase", "refund", "fee", "interest", "cashback", "bill_payment", "own_transfer", "income"]);

export const importStatementInput = z.object({
  sourceId: z.string().describe("From list_sources. Match issuer + last 4 on the PDF."),
  statementMonth: isoMonth.describe("The statement's month (from the statement date)."),
  periodStart: isoDate.optional(),
  periodEnd: isoDate.describe("Statement date."),
  file: z.object({
    driveFileId: z.string().min(1),
    fileMd5: z.string().optional().describe("Drive md5Checksum, if your tool shows it."),
    fileName: z.string(),
  }),
  totals: z.object({
    debits: money.describe("Total of new charges on the statement."),
    credits: money.describe("Total of payments and credits, as a positive number."),
    openingBalance: money.optional(),
    closingBalance: money.optional(),
  }),
  rows: z
    .array(
      z.object({
        txnDate: isoDate,
        postDate: isoDate.optional(),
        description: z.string().min(1),
        amount: money,
        foreignCurrency: z.string().length(3).optional(),
        foreignAmount: z.string().optional(),
        type: txnType.optional().describe("Leave out if unsure. The server decides from rules."),
        method: z.enum(["card", "paynow", "giro", "transfer", "cash", "other"]).optional(),
        suggestedCategory: z
          .string()
          .optional()
          .describe("A name from list_categories. Used only if no rule matches; it is marked for review."),
      }),
    )
    .min(1)
    .max(500),
  agentLabel: z.string().max(40).optional().describe('Who you are, e.g. "Claude". Shown on the Import page.'),
  dryRun: z.boolean().optional().describe("Check and preview only. Nothing is saved."),
});

const READ = { readOnlyHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

type ToolCtx = { http?: { authInfo?: { token?: string } } };

/** Runs a tool body with the caller's key, turning errors into tool errors. */
function withKey<A>(run: (apiKey: string, args: A) => Promise<Record<string, unknown>>) {
  return async (args: A, ctx: ToolCtx) => {
    try {
      return jsonResult(await run(requireApiKey(ctx.http?.authInfo?.token), args));
    } catch (error) {
      return errorResult(error);
    }
  };
}

/** For tools with no inputSchema: the SDK calls them with the context only. */
function withKeyNoArgs(run: (apiKey: string) => Promise<Record<string, unknown>>) {
  return async (ctx: ToolCtx) => {
    try {
      return jsonResult(await run(requireApiKey(ctx.http?.authInfo?.token)));
    } catch (error) {
      return errorResult(error);
    }
  };
}

export const PROCESS_STATEMENTS_PROMPT = `Import card and bank statements from Google Drive into the spending tracker.

1. Call list_sources, list_categories and list_rules once.
2. List the PDFs in the Drive folder "Unprocessed". Get each file's id, name and md5Checksum.
3. Call get_file_status with all ids (and md5s). Skip files that are imported or skipped. Retry a failed file once.
4. For each new PDF, read it. Find the issuer and the last 4 digits of the card or account, and match them to a source. No match: record_file_status as skipped, with the reason.
5. Read the statement date, the total of new charges, the total of payments and credits, the opening and closing balances if printed, and every row.
   A bank account statement: withdrawals are debits (positive amounts), deposits are credits (negative), with the opening and closing balances. The server reads PayNow, GIRO and transfers from the row text, treats deposits as income and excludes card bill payments and own-account transfers by rule, so send the rows as printed.
6. Call import_statement with dryRun: true and read the preview.
7. On total_mismatch, read the PDF again: the usual cause is a missed row at a page break, or a credit with the wrong sign. On a second miss, record_file_status as failed with the gap.
8. Call import_statement again without dryRun.
9. Optional: move the PDF to its bank folder. The site never depends on the move.
10. Report: statements imported, rows that need review, files skipped or failed. Then call list_missing_statements and name the gaps.

Never send a full card number: the server keeps the last 4 digits only.
Never create categories. You may suggest a category name per row, and suggest a rule with suggest_rule; it does nothing until Marcus approves it.
Never delete data. A wrong import is removed on the Import page, and the file can then be imported again.
A password-protected PDF: record_file_status as failed with reason "locked". Do not ask for passwords.`;

export function registerSpendingTools(server: McpServer): void {
  server.registerTool(
    "list_sources",
    {
      title: "List cards and accounts",
      description: "The cards, bank accounts and cash sources statements are imported into: id, name, kind, issuer and last 4 digits.",
      annotations: READ,
    },
    withKeyNoArgs(async (apiKey) => ({ sources: await getConvex().query(api.spending.mcp.listSourcesForKey, { apiKey }) })),
  );

  server.registerTool(
    "list_categories",
    {
      title: "List spending categories",
      description: "Category ids and names. Use a name as a row's suggestedCategory, or an id in update_transaction and suggest_rule.",
      annotations: READ,
    },
    withKeyNoArgs(async (apiKey) => ({ categories: await getConvex().query(api.spending.mcp.listCategoriesForKey, { apiKey }) })),
  );

  server.registerTool(
    "list_rules",
    {
      title: "List merchant rules",
      description:
        "Merchant rules map a merchant key to a category at import. With merchantKey (a description works too), returns only the active rule that would match it. Suggested rules never match until Marcus approves them.",
      inputSchema: z.object({
        merchantKey: z.string().optional(),
        sourceId: z.string().optional().describe("With merchantKey: also consider rules limited to this source."),
      }),
      annotations: READ,
    },
    withKey(async (apiKey, args: { merchantKey?: string; sourceId?: string }) =>
      getConvex().query(api.spending.mcp.listRules, { apiKey, ...args }),
    ),
  );

  server.registerTool(
    "get_file_status",
    {
      title: "Check Drive files",
      description:
        "Import status of Drive PDFs: new, imported, skipped or failed (with reason and statement id). Looks up by Drive file id, then by md5. Call before reading PDFs, and skip imported and skipped files.",
      inputSchema: z.object({
        driveFileIds: z.array(z.string()).min(1).max(100),
        fileMd5s: z.array(z.string()).optional().describe("Same length and order as driveFileIds."),
      }),
      annotations: READ,
    },
    withKey(async (apiKey, args: { driveFileIds: string[]; fileMd5s?: string[] }) => ({
      files: await getConvex().query(api.spending.mcp.getFileStatus, { apiKey, ...args }),
    })),
  );

  server.registerTool(
    "list_missing_statements",
    {
      title: "List missing statements",
      description: "Card and bank statement months with no import between fromMonth and toMonth (default: last month, Singapore time).",
      inputSchema: z.object({ fromMonth: isoMonth, toMonth: isoMonth.optional() }),
      annotations: READ,
    },
    withKey(async (apiKey, args: { fromMonth: string; toMonth?: string }) =>
      getConvex().query(api.spending.mcp.listMissingStatements, { apiKey, ...args }),
    ),
  );

  server.registerTool(
    "import_statement",
    {
      title: "Import one statement",
      description:
        "Imports one statement PDF as one transaction. The server checks that the rows add up to the printed totals exactly (and the balances, if given); on total_mismatch nothing is saved and the error gives the side and the gap in cents. Rules set categories; your suggestedCategory is used only when no rule matches and is marked for review. A file imported before returns already_imported, so a retry is safe. Use dryRun: true first.",
      inputSchema: importStatementInput,
      annotations: { ...WRITE, idempotentHint: true },
    },
    withKey(async (apiKey, input: z.infer<typeof importStatementInput>) =>
      getConvex().mutation(api.spending.mcp.importStatement, { apiKey, input }),
    ),
  );

  server.registerTool(
    "record_file_status",
    {
      title: "Record a skipped or failed file",
      description:
        "Records a Drive PDF that was skipped (for example no matching source) or failed (for example a second total mismatch, or a locked PDF), with a reason. Never changes a file that is already imported.",
      inputSchema: z.object({
        driveFileId: z.string().min(1),
        fileName: z.string(),
        fileMd5: z.string().optional(),
        status: z.enum(["skipped", "failed"]),
        reason: z.string().min(1).max(300),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    withKey(async (apiKey, args: { driveFileId: string; fileName: string; fileMd5?: string; status: "skipped" | "failed"; reason: string }) =>
      getConvex().mutation(api.spending.mcp.recordFileStatus, { apiKey, ...args }),
    ),
  );

  server.registerTool(
    "list_spending",
    {
      title: "List spending rows",
      description:
        "Statement and manual rows, newest first. Months come from the transaction date. Amounts are SGD cents (positive = money out) with formatted text. Page with nextCursor.",
      inputSchema: z.object({
        month: isoMonth.optional(),
        sourceId: z.string().optional(),
        categoryId: z.string().optional(),
        flaggedOnly: z.boolean().optional().describe("Only rows that need review."),
        limit: z.number().int().min(1).max(200).optional(),
        cursor: z.string().nullable().optional(),
      }),
      annotations: READ,
    },
    withKey(async (apiKey, args: { month?: string; sourceId?: string; categoryId?: string; flaggedOnly?: boolean; limit?: number; cursor?: string | null }) =>
      getConvex().query(api.spending.mcp.listSpending, { apiKey, ...args }),
    ),
  );

  server.registerTool(
    "get_spending_summary",
    {
      title: "Monthly spending summary",
      description:
        "One month by transaction date: total spend, spend by category and by source, and how many rows need review. Bill payments, own transfers, income and excluded rows do not count; refunds net against their category.",
      inputSchema: z.object({ month: isoMonth }),
      annotations: READ,
    },
    withKey(async (apiKey, args: { month: string }) => getConvex().query(api.spending.mcp.getSpendingSummary, { apiKey, ...args })),
  );

  server.registerTool(
    "update_transaction",
    {
      title: "Update one row",
      description:
        "Sets a row's category, excluded flag or notes. A category or excluded change from an agent goes to Marcus's review list. Rows whose category Marcus set by hand cannot be recategorised. There is no delete.",
      inputSchema: z.object({
        id: z.string(),
        categoryId: z.string().optional(),
        excluded: z.boolean().optional(),
        notes: z.string().max(500).optional().describe("Empty string clears the notes."),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    withKey(async (apiKey, args: { id: string; categoryId?: string; excluded?: boolean; notes?: string }) => ({
      transaction: await getConvex().mutation(api.spending.mcp.updateTransaction, { apiKey, ...args }),
    })),
  );

  server.registerTool(
    "add_expense",
    {
      title: "Add one expense",
      description:
        "Adds one expense that is not on a statement yet: cash, or a PayNow before the bank statement arrives. Omit sourceId for Cash; otherwise use an id from list_sources. A categoryId goes to Marcus's review list, like any agent category; without one, an active rule may set it. When the statement row arrives on the same source, date and amount, both rows are flagged possible_duplicate and Marcus keeps one. Sending the same expense again within a minute returns duplicate_retry unless allowDuplicate is true.",
      inputSchema: z.object({
        txnDate: z.string().describe("YYYY-MM-DD, not in the future (Singapore time)."),
        description: z.string().min(1).max(200).describe("What it was, e.g. 'Hawker lunch' or the PayNow name. Never a full card or account number."),
        amount: z.string().describe("Money out in SGD as written, e.g. '12.50'. Above 0."),
        sourceId: z.string().optional().describe("Omit for Cash."),
        method: z.enum(["card", "paynow", "giro", "transfer", "cash", "other"]).optional().describe("Default: cash for Cash, card for a card; for a bank account it is read from the description (PayNow, GIRO, transfer), else other."),
        categoryId: z.string().optional(),
        notes: z.string().max(500).optional(),
        allowDuplicate: z.boolean().optional(),
      }),
      annotations: WRITE,
    },
    withKey(
      async (
        apiKey,
        args: {
          txnDate: string;
          description: string;
          amount: string;
          sourceId?: string;
          method?: "card" | "paynow" | "giro" | "transfer" | "cash" | "other";
          categoryId?: string;
          notes?: string;
          allowDuplicate?: boolean;
        },
      ) => ({ transaction: await getConvex().mutation(api.spending.mcp.addExpense, { apiKey, ...args }) }),
    ),
  );

  server.registerTool(
    "suggest_rule",
    {
      title: "Suggest a merchant rule",
      description:
        "Suggests a rule that maps a merchant key pattern to a category (and optionally a type and excluded). It is saved as a suggestion and does nothing until Marcus approves it on the Rules page. Patterns compare with merchantKey: exact, prefix (whole words) or contains (whole words).",
      inputSchema: z.object({
        pattern: z.string().min(2).max(80),
        match: z.enum(["exact", "prefix", "contains"]),
        categoryId: z.string(),
        sourceId: z.string().optional().describe("Limit the rule to one source."),
        setType: txnType.optional(),
        setExcluded: z.boolean().optional(),
        reason: z.string().min(1).max(300).describe("One sentence for Marcus: why this rule."),
        agentLabel: z.string().max(40).optional(),
      }),
      annotations: { ...WRITE, idempotentHint: true },
    },
    withKey(
      async (
        apiKey,
        args: {
          pattern: string;
          match: "exact" | "prefix" | "contains";
          categoryId: string;
          sourceId?: string;
          setType?: z.infer<typeof txnType>;
          setExcluded?: boolean;
          reason: string;
          agentLabel?: string;
        },
      ) => getConvex().mutation(api.spending.mcp.suggestRule, { apiKey, ...args }),
    ),
  );

  server.registerPrompt(
    "process_statements",
    {
      title: "Process statements",
      description: "The workflow for importing statement PDFs from Google Drive, one import_statement call per PDF.",
    },
    () => ({
      messages: [{ role: "user" as const, content: { type: "text" as const, text: PROCESS_STATEMENTS_PROMPT } }],
    }),
  );
}
