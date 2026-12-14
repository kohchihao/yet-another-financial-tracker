import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Flag, TxnType } from "../../spending/validators";
import { addMonths } from "./dates";

/**
 * The five review flags (see the build plan, "Flags"):
 *
 *   uncategorised       no rule and no valid agent suggestion
 *   new_merchant        no earlier row with this merchantKey
 *   possible_duplicate  same source, txnDate, amount and merchantKey in
 *                       another statement or as a manual row
 *   fx_fee              a fee with an FX text, or a fee on the same date as
 *                       a foreign-currency row of the same import
 *   price_change        the merchant had one amount 2+ times in the 3 months
 *                       before, and this amount is different
 *
 * Backfilled rows get no flags. Rows from the agent's category guess need
 * review without a flag (see needsReviewFor).
 */

/** The row fields the flags look at. */
export interface FlagRow {
  sourceId: Id<"fundingSources">;
  txnDate: string;
  description: string;
  merchantKey: string;
  amountCents: number;
  type: TxnType;
  excluded: boolean;
  foreignCurrency?: string;
  categoryId?: Id<"categories">;
}

/** What the flags know about the other rows of the same import. */
export interface BatchContext {
  /** merchantKeys of the rows of this import that come before this one. */
  seenMerchants: ReadonlySet<string>;
  /** txnDate|sourceId pairs that have a foreign-currency row in this import. */
  foreignDates: ReadonlySet<string>;
}

/** Rows already stored that `possible_duplicate` matched, to flag them too. */
export interface FlagResult {
  flags: Flag[];
  duplicateOf: Id<"spendingTransactions">[];
}

const FX_FEE_TEXT = /\b(FOREIGN|FX|FCY|CCY|CURRENCY|CROSS[- ]?BORDER|OVERSEAS)\b/i;
/** Most rows read for one merchant's price history. */
const PRICE_HISTORY_LIMIT = 100;
const DUPLICATE_LIMIT = 20;

export function foreignDateKey(row: Pick<FlagRow, "txnDate" | "sourceId">): string {
  return `${row.txnDate}|${row.sourceId}`;
}

/** True for a fee row that is an FX fee by its text or its neighbours. */
export function isFxFee(row: FlagRow, batch: Pick<BatchContext, "foreignDates">): boolean {
  if (row.type !== "fee") return false;
  return FX_FEE_TEXT.test(row.description) || batch.foreignDates.has(foreignDateKey(row));
}

/**
 * Pure part of price_change: `history` are the merchant's money-out amounts
 * in the 3 months before. True when some amount repeats 2+ times and this
 * amount is none of the repeated ones.
 */
export function isPriceChange(amountCents: number, history: readonly number[]): boolean {
  const counts = new Map<number, number>();
  for (const cents of history) counts.set(cents, (counts.get(cents) ?? 0) + 1);
  const repeated = [...counts].filter(([, n]) => n >= 2).map(([cents]) => cents);
  return repeated.length > 0 && !repeated.includes(amountCents);
}

/**
 * Computes the flags of one new row against the rows already stored.
 * `statementId` is the statement being imported (undefined for a manual
 * row); stored rows of the same statement never count as duplicates.
 */
export async function computeFlags(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  row: FlagRow,
  batch: BatchContext,
  statementId?: Id<"statements">,
): Promise<FlagResult> {
  const flags: Flag[] = [];
  const duplicateOf: Id<"spendingTransactions">[] = [];
  const counts = !row.excluded;

  if (row.categoryId === undefined) flags.push("uncategorised");

  if (counts && !batch.seenMerchants.has(row.merchantKey)) {
    const earlier = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_merchantKey_and_txnDate", (q) =>
        q.eq("userId", userId).eq("merchantKey", row.merchantKey),
      )
      .first();
    if (earlier === null) flags.push("new_merchant");
  }

  const sameDay = await ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_merchantKey_and_txnDate", (q) =>
      q.eq("userId", userId).eq("merchantKey", row.merchantKey).eq("txnDate", row.txnDate),
    )
    .take(DUPLICATE_LIMIT);
  for (const other of sameDay) {
    if (
      other.sourceId === row.sourceId &&
      other.amountCents === row.amountCents &&
      (statementId === undefined || other.statementId !== statementId)
    ) {
      duplicateOf.push(other._id);
    }
  }
  if (duplicateOf.length > 0) flags.push("possible_duplicate");

  if (isFxFee(row, batch)) flags.push("fx_fee");

  if (counts && row.type === "purchase" && row.amountCents > 0) {
    const history = await priceHistory(ctx, userId, row);
    if (isPriceChange(row.amountCents, history)) flags.push("price_change");
  }

  return { flags, duplicateOf };
}

/** The merchant's purchase amounts in the 3 months before `row.txnDate`. */
async function priceHistory(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
  row: FlagRow,
): Promise<number[]> {
  const from = `${addMonths(row.txnDate.slice(0, 7), -3)}${row.txnDate.slice(7)}`;
  const rows: Doc<"spendingTransactions">[] = await ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_merchantKey_and_txnDate", (q) =>
      q
        .eq("userId", userId)
        .eq("merchantKey", row.merchantKey)
        .gte("txnDate", from)
        .lt("txnDate", row.txnDate),
    )
    .order("desc")
    .take(PRICE_HISTORY_LIMIT);
  return rows
    .filter((other) => other.type === "purchase" && other.amountCents > 0 && !other.excluded)
    .map((other) => other.amountCents);
}
