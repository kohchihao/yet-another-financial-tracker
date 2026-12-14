import { ConvexError, v, type Infer } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import {
  NON_SPENDING_TYPES,
  paymentMethod,
  txnType,
  type CategorySource,
  type PaymentMethod,
  type SourceKind,
  type StatementOrigin,
  type TxnType,
} from "../../spending/validators";
import { detectBankMethod } from "./bank";
import { listCategories } from "./catalog";
import { isIsoDate, isIsoMonth } from "./dates";
import { dedupeKey } from "./dedupe";
import { computeFlags, foreignDateKey } from "./flags";
import { merchantKey } from "./merchant";
import { formatSgd, toCents } from "./money";
import { flagTwins, needsReviewFor } from "./review";
import { matchRule } from "./rules";

/**
 * The atomic statement import used by the MCP (part 9) and tests.
 *
 * One Convex mutation, so a half import cannot happen:
 *   1. the source must be the caller's;
 *   2. a Drive file (by id, then md5) already imported returns
 *      `already_imported` and writes nothing, so a retry is safe;
 *   3. a statement for the same source + month refuses with
 *      `statement_exists`;
 *   4. the row sums must equal the printed totals exactly (and the
 *      balances, when given), else `total_mismatch` with the gap;
 *   5. per row: active rule, else the agent's category (marked for review),
 *      else uncategorised; then the flags;
 *   6. `dryRun` returns the preview here and writes nothing;
 *   7. inserts the statement, the rows and the driveFiles row.
 */

export const MAX_IMPORT_ROWS = 500;
/** Rows listed in the result's `reviewRows`. The counts cover all rows. */
const REVIEW_ROWS_LIMIT = 100;

export const importStatementInput = v.object({
  sourceId: v.string(),
  statementMonth: v.string(),
  periodStart: v.optional(v.string()),
  periodEnd: v.string(),
  file: v.object({
    driveFileId: v.string(),
    fileMd5: v.optional(v.string()),
    fileName: v.string(),
  }),
  totals: v.object({
    debits: v.string(),
    credits: v.string(),
    openingBalance: v.optional(v.string()),
    closingBalance: v.optional(v.string()),
  }),
  rows: v.array(
    v.object({
      txnDate: v.string(),
      postDate: v.optional(v.string()),
      description: v.string(),
      amount: v.string(),
      foreignCurrency: v.optional(v.string()),
      foreignAmount: v.optional(v.string()),
      type: v.optional(txnType),
      method: v.optional(paymentMethod),
      suggestedCategory: v.optional(v.string()),
    }),
  ),
  agentLabel: v.optional(v.string()),
  dryRun: v.optional(v.boolean()),
});
export type ImportStatementInput = Infer<typeof importStatementInput>;

export type ImportErrorCode =
  | "total_mismatch"
  | "statement_exists"
  | "already_imported"
  | "unknown_source"
  | "unknown_category"
  | "bad_amount"
  | "bad_input";

/** The `data` of every ConvexError this import throws. */
export interface ImportErrorData {
  code: ImportErrorCode;
  message: string;
  [detail: string]: string | number | null | undefined;
}

function fail(code: ImportErrorCode, message: string, details: Record<string, string | number> = {}): never {
  throw new ConvexError({ code, message, ...details } satisfies ImportErrorData);
}

export const importResult = v.object({
  status: v.union(v.literal("imported"), v.literal("preview"), v.literal("already_imported")),
  statementId: v.union(v.id("statements"), v.null()),
  rowCount: v.number(),
  debitsCents: v.number(),
  creditsCents: v.number(),
  categoriesApplied: v.object({ rule: v.number(), agent: v.number(), none: v.number() }),
  flagCounts: v.object({
    uncategorised: v.number(),
    new_merchant: v.number(),
    possible_duplicate: v.number(),
    fx_fee: v.number(),
    price_change: v.number(),
  }),
  needsReview: v.number(),
  reviewRows: v.array(
    v.object({
      index: v.number(),
      txnDate: v.string(),
      description: v.string(),
      amountCents: v.number(),
      category: v.union(v.string(), v.null()),
      categorySource: v.string(),
      flags: v.array(v.string()),
    }),
  ),
  warnings: v.array(v.string()),
});
export type ImportResult = Infer<typeof importResult>;

export interface ImportContext {
  userId: Id<"users">;
  origin: StatementOrigin;
  apiKeyId?: Id<"apiKeys">;
  input: ImportStatementInput;
}

/** A full card number never gets stored: keep its last 4 digits only. */
export function maskCardNumbers(text: string): string {
  return text.replace(/\b(?:\d[ -]?){12,18}\d\b/g, (match) => `••${match.replace(/\D/g, "").slice(-4)}`);
}

const BILL_PAYMENT_TEXT = /\b(PAYMENT\b.*\bTHANK YOU|THANK YOU\b.*\bPAYMENT|PAYMENT RECEIVED|BILL PAYMENT|GIRO PAYMENT|FAST PAYMENT)\b/i;
/**
 * Bank account withdrawals that are not spending. Paying a card bill from
 * the bank would count the card's rows twice; moving money to an own
 * account is not spending at all. A plain GIRO bill (utilities) stays a
 * purchase. The seeded per-account rules cover the same texts.
 */
const BANK_OWN_TRANSFER_TEXT = /\b(TO|FROM)?\s*OWN\s+(ACCOUNT|ACCT|A\/C)\b/i;
const BANK_CARD_BILL_TEXT = /\b(BILL PAYMENT|CARD PAYMENT|CREDIT CARD)\b/i;
const BANK_CARD_ISSUER_TEXT =
  /\b(CITI(BANK)?|UOB|DBS|POSB|OCBC|HSBC|AMEX|AMERICAN EXPRESS|STANDARD CHARTERED|SCB|MAYBANK|TRUST)\b.*\b(CARD|CARDS|VISA|MASTERCARD|CC)\b/i;
const FEE_TEXT = /\b(FEE|CHARGE|SURCHARGE)\b/i;
const INTEREST_TEXT = /\bINTEREST\b/i;
const CASHBACK_TEXT = /\b(CASHBACK|CASH BACK|REBATE)\b/i;

/**
 * The type when neither a rule nor the agent gives one. A credit on a card
 * that reads like a payment is a bill payment, so it never nets against a
 * category.
 */
export function inferType(description: string, amountCents: number, kind: SourceKind): TxnType {
  if (kind === "bank_account") {
    // Money into the account (salary, interest, a friend paying back) is
    // income: excluded, and out of the version 1 charts.
    if (amountCents < 0) return "income";
    if (BANK_OWN_TRANSFER_TEXT.test(description)) return "own_transfer";
    if (BANK_CARD_BILL_TEXT.test(description) || BANK_CARD_ISSUER_TEXT.test(description)) return "bill_payment";
  }
  if (amountCents < 0) {
    if (kind === "credit_card" && BILL_PAYMENT_TEXT.test(description)) return "bill_payment";
    if (CASHBACK_TEXT.test(description)) return "cashback";
    return "refund";
  }
  if (INTEREST_TEXT.test(description)) return "interest";
  if (FEE_TEXT.test(description)) return "fee";
  return "purchase";
}

/** The method when the row gives none. Bank rows read it from the text. */
export function defaultMethod(kind: SourceKind, description = ""): PaymentMethod {
  switch (kind) {
    case "credit_card":
      return "card";
    case "cash":
      return "cash";
    case "bank_account":
      return detectBankMethod(description);
  }
}

/**
 * The printed totals must equal the row sums exactly. Credit cards owe:
 * opening + debits - credits = closing. Bank accounts hold money:
 * opening - debits + credits = closing.
 */
export function checkTotals(
  sums: { debitsCents: number; creditsCents: number },
  printed: { debitsCents: number; creditsCents: number; openingCents?: number; closingCents?: number },
  kind: SourceKind,
): { side: "debits" | "credits" | "balance"; expectedCents: number; gotCents: number } | null {
  if (sums.debitsCents !== printed.debitsCents) {
    return { side: "debits", expectedCents: printed.debitsCents, gotCents: sums.debitsCents };
  }
  if (sums.creditsCents !== printed.creditsCents) {
    return { side: "credits", expectedCents: printed.creditsCents, gotCents: sums.creditsCents };
  }
  if (printed.openingCents !== undefined && printed.closingCents !== undefined) {
    const direction = kind === "bank_account" ? -1 : 1;
    const got = printed.openingCents + direction * (sums.debitsCents - sums.creditsCents);
    if (got !== printed.closingCents) {
      return { side: "balance", expectedCents: printed.closingCents, gotCents: got };
    }
  }
  return null;
}

function parseCents(value: string, label: string, details: Record<string, string | number> = {}): number {
  try {
    return toCents(value);
  } catch {
    return fail("bad_amount", `${label}: "${value}" is not an amount as printed, e.g. 1,234.50.`, details);
  }
}

function checkDate(value: string, label: string, details: Record<string, string | number> = {}): void {
  if (!isIsoDate(value)) fail("bad_input", `${label}: "${value}" is not a date (YYYY-MM-DD).`, details);
}

interface PreparedRow {
  index: number;
  doc: Omit<Doc<"spendingTransactions">, "_id" | "_creationTime" | "statementId">;
  duplicateOf: Id<"spendingTransactions">[];
  categoryName: string | null;
  ruleId: Id<"merchantRules"> | null;
}

export async function runStatementImport(ctx: MutationCtx, args: ImportContext): Promise<ImportResult> {
  const { userId, input } = args;
  const dryRun = input.dryRun === true;

  // 1. Source.
  const sourceId = ctx.db.normalizeId("fundingSources", input.sourceId);
  const source = sourceId ? await ctx.db.get(sourceId) : null;
  if (!source || source.userId !== userId) {
    fail("unknown_source", `No source with id "${input.sourceId}". Use an id from list_sources.`);
  }
  if (source.archivedAt !== undefined) {
    fail("unknown_source", `Source "${source.name}" is archived.`);
  }

  // Shape checks the validator cannot do.
  if (!isIsoMonth(input.statementMonth)) {
    fail("bad_input", `statementMonth "${input.statementMonth}" is not a month (YYYY-MM).`);
  }
  checkDate(input.periodEnd, "periodEnd");
  if (input.periodStart !== undefined) checkDate(input.periodStart, "periodStart");
  if (input.rows.length === 0 || input.rows.length > MAX_IMPORT_ROWS) {
    fail("bad_input", `A statement needs 1 to ${MAX_IMPORT_ROWS} rows; got ${input.rows.length}.`);
  }
  const driveFileId = input.file.driveFileId.trim();
  if (driveFileId === "") fail("bad_input", "file.driveFileId is empty.");
  const agentLabel = input.agentLabel?.trim().slice(0, 40) || undefined;

  // 2. Drive file dedupe: by id, then by md5.
  const fileById = await ctx.db
    .query("driveFiles")
    .withIndex("by_userId_and_driveFileId", (q) => q.eq("userId", userId).eq("driveFileId", driveFileId))
    .unique();
  const fileMd5 = input.file.fileMd5?.trim() || undefined;
  const fileByMd5 =
    fileMd5 === undefined
      ? null
      : await ctx.db
          .query("driveFiles")
          .withIndex("by_userId_and_fileMd5", (q) => q.eq("userId", userId).eq("fileMd5", fileMd5))
          .first();
  const imported = [fileById, fileByMd5].find((file) => file?.status === "imported");
  if (imported) {
    return {
      ...emptyResult("already_imported"),
      statementId: imported.statementId ?? null,
      warnings: [
        imported.driveFileId === driveFileId
          ? "This file was imported before. Nothing was written."
          : `A file with the same md5 (${imported.fileName}) was imported before. Nothing was written.`,
      ],
    };
  }

  // 3. One statement per source and month.
  const existing = await ctx.db
    .query("statements")
    .withIndex("by_userId_and_sourceId_and_statementMonth", (q) =>
      q.eq("userId", userId).eq("sourceId", source._id).eq("statementMonth", input.statementMonth),
    )
    .first();
  if (existing) {
    fail(
      "statement_exists",
      `${source.name} already has a ${input.statementMonth} statement (${existing.origin}). Delete it on the Import page to import again.`,
      { statementId: existing._id },
    );
  }

  // 4. Amounts and the total check.
  const amounts = input.rows.map((row, index) => parseCents(row.amount, `rows[${index}].amount`, { index }));
  const printed = {
    debitsCents: parseCents(input.totals.debits, "totals.debits"),
    creditsCents: Math.abs(parseCents(input.totals.credits, "totals.credits")),
    openingCents:
      input.totals.openingBalance === undefined ? undefined : parseCents(input.totals.openingBalance, "totals.openingBalance"),
    closingCents:
      input.totals.closingBalance === undefined ? undefined : parseCents(input.totals.closingBalance, "totals.closingBalance"),
  };
  const sums = {
    debitsCents: amounts.filter((c) => c > 0).reduce((a, c) => a + c, 0),
    creditsCents: -amounts.filter((c) => c < 0).reduce((a, c) => a + c, 0),
  };
  const mismatch = checkTotals(sums, printed, source.kind);
  if (mismatch) {
    const gap = mismatch.gotCents - mismatch.expectedCents;
    fail(
      "total_mismatch",
      `The ${mismatch.side} do not match: the statement says ${formatSgd(mismatch.expectedCents)}, the rows give ${formatSgd(mismatch.gotCents)} (${gap > 0 ? "+" : ""}${formatSgd(gap)}). Read the PDF again: a row may be missed at a page break, or a credit may have the wrong sign.`,
      { side: mismatch.side, expectedCents: mismatch.expectedCents, gotCents: mismatch.gotCents },
    );
  }

  // 5. Rules, categories and flags per row.
  const rules = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", "active"))
    .collect();
  const categories = await listCategories(ctx, userId, { includeArchived: true });
  const categoryById = new Map(categories.map((c) => [c._id, c]));
  const activeByName = new Map(
    categories.filter((c) => c.archivedAt === undefined).map((c) => [c.name.toLowerCase(), c]),
  );

  const warnings: string[] = [];
  const unknownSuggestions = new Set<string>();
  const foreignDates = new Set<string>();
  input.rows.forEach((row) => {
    if (row.foreignCurrency) foreignDates.add(foreignDateKey({ txnDate: row.txnDate, sourceId: source._id }));
  });

  const order = input.rows.map((_, index) => index).sort((a, b) =>
    input.rows[a].txnDate === input.rows[b].txnDate
      ? a - b
      : input.rows[a].txnDate < input.rows[b].txnDate
        ? -1
        : 1,
  );
  const seenMerchants = new Set<string>();
  const occurrences = new Map<string, number>();
  const prepared: PreparedRow[] = [];
  const now = Date.now();

  for (const index of order) {
    const row = input.rows[index];
    const at = { index };
    checkDate(row.txnDate, `rows[${index}].txnDate`, at);
    if (row.postDate !== undefined) checkDate(row.postDate, `rows[${index}].postDate`, at);
    const description = maskCardNumbers(row.description.replace(/\s+/g, " ").trim());
    if (description === "") fail("bad_input", `rows[${index}].description is empty.`, at);

    const amountCents = amounts[index];
    const key = merchantKey(description) || description.toUpperCase();
    const rule = matchRule(rules, { merchantKey: key, sourceId: source._id });

    let categoryId: Id<"categories"> | undefined;
    let categorySource: CategorySource = "none";
    if (rule) {
      categoryId = rule.categoryId;
      categorySource = "rule";
    } else if (row.suggestedCategory !== undefined && row.suggestedCategory.trim() !== "") {
      const suggested = activeByName.get(row.suggestedCategory.replace(/\s+/g, " ").trim().toLowerCase());
      if (suggested) {
        categoryId = suggested._id;
        categorySource = "agent";
      } else {
        unknownSuggestions.add(row.suggestedCategory.trim());
      }
    }

    const type = rule?.setType ?? row.type ?? inferType(description, amountCents, source.kind);
    const excluded = rule?.setExcluded ?? NON_SPENDING_TYPES.includes(type);

    let foreignCurrency: string | undefined;
    let foreignAmount: number | undefined;
    if (row.foreignCurrency !== undefined) {
      foreignCurrency = row.foreignCurrency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(foreignCurrency)) {
        fail("bad_input", `rows[${index}].foreignCurrency "${row.foreignCurrency}" is not a 3-letter code.`, at);
      }
      if (row.foreignAmount !== undefined) {
        foreignAmount = parseCents(row.foreignAmount, `rows[${index}].foreignAmount`, at) / 100;
      }
    }

    const { flags, duplicateOf } = await computeFlags(ctx, userId, {
      sourceId: source._id,
      txnDate: row.txnDate,
      description,
      merchantKey: key,
      amountCents,
      type,
      excluded,
      foreignCurrency,
      categoryId,
    }, { seenMerchants, foreignDates });
    seenMerchants.add(key);

    const dedupeBase = [row.txnDate, amountCents, key].join("|");
    const occurrence = occurrences.get(dedupeBase) ?? 0;
    occurrences.set(dedupeBase, occurrence + 1);

    prepared.push({
      index,
      duplicateOf,
      categoryName: categoryId ? (categoryById.get(categoryId)?.name ?? null) : null,
      ruleId: rule?._id ?? null,
      doc: {
        userId,
        sourceId: source._id,
        txnDate: row.txnDate,
        postDate: row.postDate,
        month: row.txnDate.slice(0, 7),
        description,
        merchantKey: key,
        amountCents,
        foreignCurrency,
        foreignAmount,
        type,
        method: row.method ?? defaultMethod(source.kind, description),
        categoryId,
        categorySource,
        excluded,
        flags,
        needsReview: needsReviewFor(flags, categorySource),
        dedupeKey: dedupeKey({ sourceId: source._id, txnDate: row.txnDate, amountCents, merchantKey: key, occurrence }),
        createdAt: now,
      },
    });
  }
  prepared.sort((a, b) => a.index - b.index);

  if (unknownSuggestions.size > 0) {
    warnings.push(
      `Unknown suggestedCategory ${[...unknownSuggestions].map((n) => `"${n}"`).join(", ")}: those rows are uncategorised. Use names from list_categories.`,
    );
  }

  const result = summarise(prepared, sums, warnings);
  if (dryRun) return { ...result, status: "preview", statementId: null };

  // 7. Write it all in this one transaction.
  const statementId = await ctx.db.insert("statements", {
    userId,
    sourceId: source._id,
    statementMonth: input.statementMonth,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    origin: args.origin,
    driveFileId,
    debitsCents: sums.debitsCents,
    creditsCents: sums.creditsCents,
    openingBalanceCents: printed.openingCents,
    closingBalanceCents: printed.closingCents,
    rowCount: prepared.length,
    importedAt: now,
    apiKeyId: args.apiKeyId,
    agentLabel,
  });

  const flaggedAsDuplicate = new Set<Id<"spendingTransactions">>();
  const ruleHits = new Map<Id<"merchantRules">, number>();
  for (const row of prepared) {
    await ctx.db.insert("spendingTransactions", { ...row.doc, statementId });
    if (row.ruleId) ruleHits.set(row.ruleId, (ruleHits.get(row.ruleId) ?? 0) + 1);
    for (const id of row.duplicateOf) flaggedAsDuplicate.add(id);
  }
  // The stored twin of a possible duplicate goes to review too, so either
  // row can be kept.
  await flagTwins(ctx, flaggedAsDuplicate);
  for (const [ruleId, hits] of ruleHits) {
    const rule = await ctx.db.get(ruleId);
    if (rule) await ctx.db.patch(ruleId, { hits: rule.hits + hits });
  }

  const fileFields = {
    fileMd5,
    fileName: input.file.fileName.trim().slice(0, 200) || driveFileId,
    status: "imported" as const,
    reason: undefined,
    statementId,
    updatedAt: now,
  };
  if (fileById) {
    await ctx.db.patch(fileById._id, { ...fileFields, attempts: fileById.attempts + 1 });
  } else {
    await ctx.db.insert("driveFiles", { userId, driveFileId, ...fileFields, attempts: 1 });
  }

  return { ...result, status: "imported", statementId };
}

function emptyResult(status: ImportResult["status"]): ImportResult {
  return {
    status,
    statementId: null,
    rowCount: 0,
    debitsCents: 0,
    creditsCents: 0,
    categoriesApplied: { rule: 0, agent: 0, none: 0 },
    flagCounts: { uncategorised: 0, new_merchant: 0, possible_duplicate: 0, fx_fee: 0, price_change: 0 },
    needsReview: 0,
    reviewRows: [],
    warnings: [],
  };
}

function summarise(
  rows: PreparedRow[],
  sums: { debitsCents: number; creditsCents: number },
  warnings: string[],
): Omit<ImportResult, "status" | "statementId"> {
  const base = emptyResult("preview");
  const categoriesApplied = { ...base.categoriesApplied };
  const flagCounts = { ...base.flagCounts };
  let needsReview = 0;
  const reviewRows: ImportResult["reviewRows"] = [];
  for (const row of rows) {
    const source = row.doc.categorySource;
    if (source === "rule" || source === "agent") categoriesApplied[source] += 1;
    else categoriesApplied.none += 1;
    for (const f of row.doc.flags) flagCounts[f] += 1;
    if (row.doc.needsReview) {
      needsReview += 1;
      if (reviewRows.length < REVIEW_ROWS_LIMIT) {
        reviewRows.push({
          index: row.index,
          txnDate: row.doc.txnDate,
          description: row.doc.description,
          amountCents: row.doc.amountCents,
          category: row.categoryName,
          categorySource: source,
          flags: row.doc.flags,
        });
      }
    }
  }
  return {
    rowCount: rows.length,
    ...sums,
    categoriesApplied,
    flagCounts,
    needsReview,
    reviewRows,
    warnings,
  };
}
