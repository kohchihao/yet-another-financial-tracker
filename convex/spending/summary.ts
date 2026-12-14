import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { query, type QueryCtx } from "../_generated/server";
import { requireSessionUser } from "../lib/spending/auth";
import { addMonths } from "../lib/spending/dates";
import { assertMonth, isSpending, monthBounds, monthsBetween } from "../lib/spending/spend";

/**
 * Dashboard totals. All amounts are integer SGD cents; the client formats
 * them. Months come from txnDate. Excluded rows and non-spending types
 * (bill payments, own transfers, income) are left out. Refunds and
 * cashback net against their category.
 */

/** Rows read for one month. A month has a few hundred rows at most. */
const MONTH_ROWS = 2000;
/** Rows read for the chart range (up to 36 months). */
const RANGE_ROWS = 10000;
/** The review count stops here; the UI shows "1000+". */
const REVIEW_CAP = 1000;

type CategoryTotal = { categoryId: Id<"categories"> | null; cents: number; count: number };

const categoryTotal = v.object({
  categoryId: v.union(v.id("categories"), v.null()),
  cents: v.number(),
  count: v.number(),
});

export const monthSummary = query({
  args: { month: v.string() },
  returns: v.object({
    month: v.string(),
    spendCents: v.number(),
    previousSpendCents: v.number(),
    changeCents: v.number(),
    /** null when the month before had no spending. */
    changeRatio: v.union(v.number(), v.null()),
    rowCount: v.number(),
    topCategory: v.union(categoryTotal, v.null()),
    reviewCount: v.number(),
  }),
  handler: async (ctx, { month }) => {
    const userId = await requireSessionUser(ctx);
    const rows = await rowsInMonth(ctx, userId, month);
    const previous = await rowsInMonth(ctx, userId, addMonths(month, -1));
    const spendCents = sumSpend(rows);
    const previousSpendCents = sumSpend(previous);
    const breakdown = byCategory(rows);
    return {
      month,
      spendCents,
      previousSpendCents,
      changeCents: spendCents - previousSpendCents,
      changeRatio: previousSpendCents > 0 ? (spendCents - previousSpendCents) / previousSpendCents : null,
      rowCount: rows.filter(isSpending).length,
      topCategory: breakdown.find((entry) => entry.cents > 0) ?? null,
      reviewCount: rows.filter((row) => row.needsReview).length,
    };
  },
});

/** Per month and per category, for the stacked area chart. Every month in the range is present. */
export const monthlyTotals = query({
  args: { fromMonth: v.string(), toMonth: v.string() },
  returns: v.array(
    v.object({ month: v.string(), totalCents: v.number(), categories: v.array(categoryTotal) }),
  ),
  handler: async (ctx, { fromMonth, toMonth }) => {
    const userId = await requireSessionUser(ctx);
    const months = monthsBetween(fromMonth, toMonth);
    const rows = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_txnDate", (q) =>
        q
          .eq("userId", userId)
          .gte("txnDate", monthBounds(fromMonth).start)
          .lte("txnDate", monthBounds(toMonth).end),
      )
      .take(RANGE_ROWS);
    const byMonth = new Map<string, Doc<"spendingTransactions">[]>(months.map((m) => [m, []]));
    for (const row of rows) byMonth.get(row.month)?.push(row);
    return months.map((month) => {
      const monthRows = byMonth.get(month)!;
      return { month, totalCents: sumSpend(monthRows), categories: byCategory(monthRows) };
    });
  },
});

/** Totals per category for one month, largest first. Uncategorised rows have categoryId null. */
export const categoryBreakdown = query({
  args: { month: v.string() },
  returns: v.array(categoryTotal),
  handler: async (ctx, { month }) => {
    const userId = await requireSessionUser(ctx);
    return byCategory(await rowsInMonth(ctx, userId, month));
  },
});

/** Rows that need review, over all months. */
export const reviewCount = query({
  args: {},
  returns: v.object({ count: v.number(), capped: v.boolean() }),
  handler: async (ctx) => {
    const userId = await requireSessionUser(ctx);
    const rows = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_needsReview_and_txnDate", (q) =>
        q.eq("userId", userId).eq("needsReview", true),
      )
      .take(REVIEW_CAP + 1);
    return { count: Math.min(rows.length, REVIEW_CAP), capped: rows.length > REVIEW_CAP };
  },
});

async function rowsInMonth(ctx: QueryCtx, userId: Id<"users">, month: string) {
  assertMonth(month);
  return ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_month", (q) => q.eq("userId", userId).eq("month", month))
    .take(MONTH_ROWS);
}

function sumSpend(rows: Doc<"spendingTransactions">[]): number {
  return rows.filter(isSpending).reduce((sum, row) => sum + row.amountCents, 0);
}

function byCategory(rows: Doc<"spendingTransactions">[]): CategoryTotal[] {
  const totals = new Map<string, CategoryTotal>();
  for (const row of rows) {
    if (!isSpending(row)) continue;
    const key = row.categoryId ?? "none";
    const entry = totals.get(key) ?? { categoryId: row.categoryId ?? null, cents: 0, count: 0 };
    entry.cents += row.amountCents;
    entry.count++;
    totals.set(key, entry);
  }
  return [...totals.values()].sort((a, b) => b.cents - a.cents);
}
