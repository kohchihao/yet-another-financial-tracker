import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { query } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";

/** Rows the review list shows at once. Clearing rows brings in the next. */
const REVIEW_LIST_LIMIT = 300;
/** Rows read to count review rows per statement. */
const REVIEW_COUNT_LIMIT = 1000;

export interface ReviewGroup {
  statementId: Id<"statements"> | null;
  sourceId: Id<"fundingSources">;
  statementMonth: string | null;
  rows: Doc<"spendingTransactions">[];
}

/**
 * The review list: rows with needsReview (a flag, or the agent's category),
 * newest first, grouped by statement. Manual rows form groups per source
 * with statementId null. With `statementId`, only that statement's rows.
 */
export const list = query({
  args: { statementId: v.optional(v.id("statements")) },
  handler: async (ctx, { statementId }) => {
    const userId = await requireSessionUser(ctx);
    let rows: Doc<"spendingTransactions">[];
    if (statementId) {
      assertOwned(await ctx.db.get(statementId), userId);
      rows = (
        await ctx.db
          .query("spendingTransactions")
          .withIndex("by_statementId", (q) => q.eq("statementId", statementId))
          .take(REVIEW_COUNT_LIMIT)
      )
        .filter((row) => row.needsReview)
        .sort((a, b) => (a.txnDate < b.txnDate ? 1 : a.txnDate > b.txnDate ? -1 : 0));
    } else {
      rows = await ctx.db
        .query("spendingTransactions")
        .withIndex("by_userId_and_needsReview_and_txnDate", (q) => q.eq("userId", userId).eq("needsReview", true))
        .order("desc")
        .take(REVIEW_LIST_LIMIT + 1);
    }
    const capped = rows.length > REVIEW_LIST_LIMIT;
    rows = rows.slice(0, REVIEW_LIST_LIMIT);

    const groups = new Map<string, ReviewGroup>();
    const statements = new Map<string, Doc<"statements"> | null>();
    for (const row of rows) {
      const key = row.statementId ?? `manual|${row.sourceId}`;
      let group = groups.get(key);
      if (!group) {
        let statement: Doc<"statements"> | null = null;
        if (row.statementId) {
          if (!statements.has(row.statementId)) statements.set(row.statementId, await ctx.db.get(row.statementId));
          statement = statements.get(row.statementId) ?? null;
        }
        group = {
          statementId: row.statementId ?? null,
          sourceId: row.sourceId,
          statementMonth: statement?.statementMonth ?? null,
          rows: [],
        };
        groups.set(key, group);
      }
      group.rows.push(row);
    }
    // Newest statement first; manual groups after the statements of the same month.
    const ordered = [...groups.values()].sort((a, b) => {
      const am = a.statementMonth ?? a.rows[0].month;
      const bm = b.statementMonth ?? b.rows[0].month;
      if (am !== bm) return am < bm ? 1 : -1;
      return (a.statementId === null ? 1 : 0) - (b.statementId === null ? 1 : 0);
    });
    return { groups: ordered, total: rows.length, capped };
  },
});

/** Review rows per statement, for the Statements tab. */
export const countsByStatement = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireSessionUser(ctx);
    const rows = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_needsReview_and_txnDate", (q) => q.eq("userId", userId).eq("needsReview", true))
      .take(REVIEW_COUNT_LIMIT);
    const counts: Record<string, number> = {};
    for (const row of rows) {
      if (row.statementId) counts[row.statementId] = (counts[row.statementId] ?? 0) + 1;
    }
    return counts;
  },
});
