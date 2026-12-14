import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { assertMonth, isSpending } from "./spend";

/** Rows read for one month. A month has a few hundred rows at most. */
const MONTH_ROWS = 2000;

export type CategoryTotal = { categoryId: Id<"categories"> | null; cents: number; count: number };

export async function rowsInMonth(ctx: QueryCtx, userId: Id<"users">, month: string) {
  assertMonth(month);
  return ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_month", (q) => q.eq("userId", userId).eq("month", month))
    .take(MONTH_ROWS);
}

export function sumSpend(rows: Doc<"spendingTransactions">[]): number {
  return rows.filter(isSpending).reduce((sum, row) => sum + row.amountCents, 0);
}

export function byCategory(rows: Doc<"spendingTransactions">[]): CategoryTotal[] {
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
