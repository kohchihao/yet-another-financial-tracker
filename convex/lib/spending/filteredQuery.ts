import type { OrderedQuery } from "convex/server";
import type { DataModel, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { monthBounds } from "./spend";

export interface Filters {
  month?: string;
  sourceId?: Id<"fundingSources">;
  categoryId?: Id<"categories">;
  uncategorised?: boolean;
  flaggedOnly?: boolean;
  search?: string;
}

/**
 * Newest first, with optional filters. One index does the main work,
 * chosen in this order:
 *   search text  → search_description (relevance order)
 *   flaggedOnly  → by_userId_and_needsReview_and_txnDate
 *   categoryId / uncategorised → by_userId_and_categoryId_and_txnDate
 *   sourceId     → by_userId_and_sourceId_and_txnDate
 *   else         → by_userId_and_txnDate
 * A month is a txnDate range on that index. The other filters run as
 * .filter() on the range, which is fine at a few hundred rows a month.
 */
export function filteredQuery(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: Filters,
): OrderedQuery<DataModel["spendingTransactions"]> {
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
      );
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
      );
  }

  if (byCategory) {
    return ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_categoryId_and_txnDate", (q) => {
        const base = q.eq("userId", userId).eq("categoryId", args.categoryId);
        return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
      })
      .order("desc")
      .filter((q) => (args.sourceId ? q.eq(q.field("sourceId"), args.sourceId) : true));
  }

  if (args.sourceId) {
    const sourceId = args.sourceId;
    return ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_sourceId_and_txnDate", (q) => {
        const base = q.eq("userId", userId).eq("sourceId", sourceId);
        return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
      })
      .order("desc");
  }

  return ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_txnDate", (q) => {
      const base = q.eq("userId", userId);
      return range ? base.gte("txnDate", range.start).lte("txnDate", range.end) : base;
    })
    .order("desc");
}
