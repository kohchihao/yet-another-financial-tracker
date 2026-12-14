import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { monthBounds } from "../lib/spending/spend";

/**
 * The Transactions table: newest first, with optional filters. One index
 * does the main work, chosen in this order:
 *   search text  → search_description (relevance order)
 *   flaggedOnly  → by_userId_and_needsReview_and_txnDate
 *   categoryId / uncategorised → by_userId_and_categoryId_and_txnDate
 *   sourceId     → by_userId_and_sourceId_and_txnDate
 *   else         → by_userId_and_txnDate
 * A month is a txnDate range on that index. The other filters run as
 * .filter() on the range, which is fine at a few hundred rows a month.
 */
export const list = query({
  args: {
    paginationOpts: paginationOptsValidator,
    month: v.optional(v.string()),
    sourceId: v.optional(v.id("fundingSources")),
    categoryId: v.optional(v.id("categories")),
    /** Rows with no category. Ignored when categoryId is set. */
    uncategorised: v.optional(v.boolean()),
    flaggedOnly: v.optional(v.boolean()),
    search: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    const range = args.month ? monthBounds(args.month) : null;
    const search = args.search?.trim();
    const byCategory = args.categoryId !== undefined || args.uncategorised === true;

    if (search) {
      return ctx.db
        .query("spendingTransactions")
        .withSearchIndex("search_description", (q) => {
          let s = q.search("description", search).eq("userId", userId);
          if (args.month) s = s.eq("month", args.month);
          if (args.sourceId) s = s.eq("sourceId", args.sourceId);
          return s;
        })
        .filter((q) =>
          q.and(
            args.flaggedOnly ? q.eq(q.field("needsReview"), true) : true,
            byCategory ? q.eq(q.field("categoryId"), args.categoryId) : true,
          ),
        )
        .paginate(args.paginationOpts);
    }

    if (args.flaggedOnly) {
      return ctx.db
        .query("spendingTransactions")
        .withIndex("by_userId_and_needsReview_and_txnDate", (q) => {
          const base = q.eq("userId", userId).eq("needsReview", true);
          return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
        })
        .order("desc")
        .filter((q) =>
          q.and(
            args.sourceId ? q.eq(q.field("sourceId"), args.sourceId) : true,
            byCategory ? q.eq(q.field("categoryId"), args.categoryId) : true,
          ),
        )
        .paginate(args.paginationOpts);
    }

    if (byCategory) {
      return ctx.db
        .query("spendingTransactions")
        .withIndex("by_userId_and_categoryId_and_txnDate", (q) => {
          const base = q.eq("userId", userId).eq("categoryId", args.categoryId);
          return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
        })
        .order("desc")
        .filter((q) => (args.sourceId ? q.eq(q.field("sourceId"), args.sourceId) : true))
        .paginate(args.paginationOpts);
    }

    if (args.sourceId) {
      const sourceId = args.sourceId;
      return ctx.db
        .query("spendingTransactions")
        .withIndex("by_userId_and_sourceId_and_txnDate", (q) => {
          const base = q.eq("userId", userId).eq("sourceId", sourceId);
          return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
        })
        .order("desc")
        .paginate(args.paginationOpts);
    }

    return ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_txnDate", (q) => {
        const base = q.eq("userId", userId);
        return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
      })
      .order("desc")
      .paginate(args.paginationOpts);
  },
});

export const get = query({
  args: { id: v.id("spendingTransactions") },
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    return assertOwned(await ctx.db.get(id), userId);
  },
});
