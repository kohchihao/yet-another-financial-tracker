import { zodToConvex } from "convex-helpers/server/zod4";
import { v, type Infer } from "convex/values";
import { isOutgoingKind, statementRowSchema } from "../../../features/statements/lib/schema";
import { needsALook, type FlaggedRow } from "./flaggedRows";

/** The Transactions page's filters, for the list and the CSV export. */
export const vTransactionFilters = v.object({
  month: v.optional(v.string()), // YYYY-MM
  cardId: v.optional(v.id("cards")),
  // One whole statement: every kind of row is listed, not just outgoing ones.
  statementId: v.optional(v.id("statements")),
  category: v.optional(zodToConvex(statementRowSchema.shape.category)),
  flaggedOnly: v.optional(v.boolean()),
  search: v.optional(v.string()), // merchant text, or an amount such as "18.40" or "S$1,174.93"
  sort: v.optional(
    v.union(v.literal("date_desc"), v.literal("date_asc"), v.literal("amount_desc"), v.literal("amount_asc")),
  ),
});
export type TransactionFilters = Infer<typeof vTransactionFilters>;

/**
 * Outgoing rows (purchases, fees, interest; excluded ones too) matching the
 * filters, sorted (default: date, newest first). With a statementId, payments,
 * refunds and cashback are in too, so the rows can be checked against the PDF.
 */
export function matchTransactions(flagged: FlaggedRow[], f: TransactionFilters) {
  const text = f.search?.trim().toUpperCase();
  const amount = text?.replace(/^S\$/, "").replaceAll(",", "");
  const isAmount = !!amount && /^\d*\.?\d+$/.test(amount);
  const newest = flagged
    .filter((flaggedRow) => {
      const { row } = flaggedRow;
      return (
        (f.statementId ? row.statementId === f.statementId : isOutgoingKind(row.kind)) &&
        (!f.month || row.txnDate.startsWith(f.month)) &&
        (!f.cardId || row.cardId === f.cardId) &&
        (!f.category || row.category === f.category) &&
        (!f.flaggedOnly || needsALook(flaggedRow)) &&
        (!text ||
          row.description.toUpperCase().includes(text) ||
          (isAmount && (row.amountCents / 100).toFixed(2).includes(amount)))
      );
    })
    .reverse(); // `flagged` is oldest first
  const sort = f.sort ?? "date_desc";
  if (sort === "date_desc") return newest;
  if (sort === "date_asc") return newest.reverse();
  // Stable sort: equal amounts stay newest first.
  const dir = sort === "amount_asc" ? 1 : -1;
  return newest.sort((a, b) => dir * (a.row.amountCents - b.row.amountCents));
}
