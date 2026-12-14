import { paginationOptsValidator, type OrderedQuery } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import {
  applyCategoryToMerchantRows,
  applyExcludedToMerchantRows,
  categoryPatch,
  reviewedPatch,
  upsertReviewRule,
} from "../lib/spending/review";
import { isSpending, monthBounds } from "../lib/spending/spend";

/** Rows read for the summary cards and the CSV export of a filtered set. */
const FILTERED_ROW_CAP = 5000;
/** Rows one bulk action takes. */
const BULK_MAX = 100;
const NOTES_MAX = 500;

/** The Transactions page filters. Also used by the summary and the export. */
const filterArgs = {
  month: v.optional(v.string()),
  sourceId: v.optional(v.id("fundingSources")),
  categoryId: v.optional(v.id("categories")),
  /** Rows with no category. Ignored when categoryId is set. */
  uncategorised: v.optional(v.boolean()),
  flaggedOnly: v.optional(v.boolean()),
  search: v.optional(v.string()),
};

interface Filters {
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
function filteredQuery(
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

export const list = query({
  args: { paginationOpts: paginationOptsValidator, ...filterArgs },
  handler: async (ctx, { paginationOpts, ...filters }) => {
    const userId = await requireSessionUser(ctx);
    return filteredQuery(ctx, userId, filters).paginate(paginationOpts);
  },
});

/** The four cards above the table, for the whole filtered set (not one page). */
export const filteredSummary = query({
  args: filterArgs,
  returns: v.object({
    rowCount: v.number(),
    spendCents: v.number(),
    moneyInCents: v.number(),
    reviewCount: v.number(),
    capped: v.boolean(),
  }),
  handler: async (ctx, filters) => {
    const userId = await requireSessionUser(ctx);
    const rows = await filteredQuery(ctx, userId, filters).take(FILTERED_ROW_CAP + 1);
    const capped = rows.length > FILTERED_ROW_CAP;
    const counted = rows.slice(0, FILTERED_ROW_CAP);
    let spendCents = 0;
    let moneyInCents = 0;
    let reviewCount = 0;
    for (const row of counted) {
      if (isSpending(row)) spendCents += row.amountCents;
      if (row.amountCents < 0 && !row.excluded) moneyInCents -= row.amountCents;
      if (row.needsReview) reviewCount++;
    }
    return { rowCount: counted.length, spendCents, moneyInCents, reviewCount, capped };
  },
});

/** Rows for the CSV export of the filtered set, with each row's statement month. */
export const exportRows = query({
  args: filterArgs,
  handler: async (ctx, filters) => {
    const userId = await requireSessionUser(ctx);
    const rows = await filteredQuery(ctx, userId, filters).take(FILTERED_ROW_CAP);
    const statementMonths = new Map<string, string>();
    const result: (Doc<"spendingTransactions"> & { statementMonth: string | null })[] = [];
    for (const row of rows) {
      let statementMonth: string | null = null;
      if (row.statementId) {
        if (!statementMonths.has(row.statementId)) {
          const statement = await ctx.db.get(row.statementId);
          statementMonths.set(row.statementId, statement?.statementMonth ?? "");
        }
        statementMonth = statementMonths.get(row.statementId) || null;
      }
      result.push({ ...row, statementMonth });
    }
    return { rows: result, capped: rows.length === FILTERED_ROW_CAP };
  },
});

export const get = query({
  args: { id: v.id("spendingTransactions") },
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    return assertOwned(await ctx.db.get(id), userId);
  },
});

// ---------------------------------------------------------------------------
// Edits from the site. MCP agents never reach these: they have their own
// functions in spending/mcp.ts, and none of those deletes.

async function ownedRow(ctx: MutationCtx, userId: Id<"users">, id: Id<"spendingTransactions">) {
  return assertOwned(await ctx.db.get(id), userId);
}

async function ownedCategory(ctx: MutationCtx, userId: Id<"users">, id: Id<"categories">) {
  const category = assertOwned(await ctx.db.get(id), userId);
  if (category.archivedAt !== undefined) throw new ConvexError("That category is archived.");
  return category;
}

/**
 * Sets a row's category. With rememberForMerchant ("Use for all"), it also
 * saves an exact rule for the merchant and gives the merchant's other open
 * rows the same category. Rows set by hand or from the sheet stay.
 */
export const setCategory = mutation({
  args: {
    id: v.id("spendingTransactions"),
    categoryId: v.id("categories"),
    rememberForMerchant: v.boolean(),
  },
  returns: v.object({ otherRowsChanged: v.number() }),
  handler: async (ctx, { id, categoryId, rememberForMerchant }) => {
    const userId = await requireSessionUser(ctx);
    const row = await ownedRow(ctx, userId, id);
    await ownedCategory(ctx, userId, categoryId);
    await ctx.db.patch(id, categoryPatch(row, categoryId, "user"));
    if (!rememberForMerchant) return { otherRowsChanged: 0 };
    await upsertReviewRule(ctx, userId, row.merchantKey, { categoryId });
    return { otherRowsChanged: await applyCategoryToMerchantRows(ctx, userId, row.merchantKey, categoryId, id) };
  },
});

/** Sets one category on up to 100 rows. "Use for all" applies per merchant. */
export const bulkSetCategory = mutation({
  args: {
    ids: v.array(v.id("spendingTransactions")),
    categoryId: v.id("categories"),
    rememberForMerchant: v.boolean(),
  },
  returns: v.object({ updated: v.number(), otherRowsChanged: v.number() }),
  handler: async (ctx, { ids, categoryId, rememberForMerchant }) => {
    const userId = await requireSessionUser(ctx);
    if (ids.length > BULK_MAX) throw new ConvexError(`At most ${BULK_MAX} rows at a time.`);
    await ownedCategory(ctx, userId, categoryId);
    const merchants = new Set<string>();
    for (const id of ids) {
      const row = await ownedRow(ctx, userId, id);
      await ctx.db.patch(id, categoryPatch(row, categoryId, "user"));
      merchants.add(row.merchantKey);
    }
    let otherRowsChanged = 0;
    if (rememberForMerchant) {
      for (const merchantKey of merchants) {
        await upsertReviewRule(ctx, userId, merchantKey, { categoryId });
        otherRowsChanged += await applyCategoryToMerchantRows(ctx, userId, merchantKey, categoryId);
      }
    }
    return { updated: ids.length, otherRowsChanged };
  },
});

/** Keeps the agent's category: the row's category becomes Marcus's own. */
export const acceptCategory = mutation({
  args: { id: v.id("spendingTransactions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const row = await ownedRow(ctx, userId, id);
    if (!row.categoryId) throw new ConvexError("This row has no category to accept.");
    await ctx.db.patch(id, categoryPatch(row, row.categoryId, "user"));
    return null;
  },
});

/**
 * Includes or excludes a row from spending totals. With alwaysForMerchant,
 * the merchant's exact rule also gets setExcluded and the merchant's other
 * rows follow. That needs a category on the row (a rule must have one).
 */
export const setExcluded = mutation({
  args: {
    id: v.id("spendingTransactions"),
    excluded: v.boolean(),
    alwaysForMerchant: v.optional(v.boolean()),
  },
  returns: v.object({ otherRowsChanged: v.number() }),
  handler: async (ctx, { id, excluded, alwaysForMerchant }) => {
    const userId = await requireSessionUser(ctx);
    const row = await ownedRow(ctx, userId, id);
    await ctx.db.patch(id, { excluded });
    if (!alwaysForMerchant) return { otherRowsChanged: 0 };
    if (!row.categoryId) throw new ConvexError("Set a category first: a merchant rule needs one.");
    await upsertReviewRule(ctx, userId, row.merchantKey, { categoryId: row.categoryId, setExcluded: excluded });
    return { otherRowsChanged: await applyExcludedToMerchantRows(ctx, userId, row.merchantKey, excluded, id) };
  },
});

/** "Mark OK": clears the flags. A row with no category stays flagged for one. */
export const markReviewed = mutation({
  args: { id: v.id("spendingTransactions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const row = await ownedRow(ctx, userId, id);
    await ctx.db.patch(id, reviewedPatch(row, Date.now()));
    return null;
  },
});

export const bulkMarkReviewed = mutation({
  args: { ids: v.array(v.id("spendingTransactions")) },
  returns: v.object({ updated: v.number() }),
  handler: async (ctx, { ids }) => {
    const userId = await requireSessionUser(ctx);
    if (ids.length > BULK_MAX) throw new ConvexError(`At most ${BULK_MAX} rows at a time.`);
    const now = Date.now();
    for (const id of ids) {
      const row = await ownedRow(ctx, userId, id);
      await ctx.db.patch(id, reviewedPatch(row, now));
    }
    return { updated: ids.length };
  },
});

export const setNotes = mutation({
  args: { id: v.id("spendingTransactions"), notes: v.string() },
  returns: v.null(),
  handler: async (ctx, { id, notes }) => {
    const userId = await requireSessionUser(ctx);
    await ownedRow(ctx, userId, id);
    const text = notes.trim();
    if (text.length > NOTES_MAX) throw new ConvexError(`Notes can be at most ${NOTES_MAX} characters.`);
    await ctx.db.patch(id, { notes: text === "" ? undefined : text });
    return null;
  },
});

/**
 * Deletes one row (a true duplicate). Site only: agents cannot delete.
 * The statement keeps its printed totals; its row count goes down by one.
 */
export const remove = mutation({
  args: { id: v.id("spendingTransactions") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const row = await ownedRow(ctx, userId, id);
    if (row.statementId) {
      const statement = await ctx.db.get(row.statementId);
      if (statement) await ctx.db.patch(statement._id, { rowCount: Math.max(0, statement.rowCount - 1) });
    }
    await ctx.db.delete(id);
    return null;
  },
});
