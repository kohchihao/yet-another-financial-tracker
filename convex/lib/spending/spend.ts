import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { NON_SPENDING_TYPES } from "../../spending/validators";
import { addMonths, isIsoMonth } from "./dates";

/**
 * True when a row adds to spending totals. Refunds and cashback count as
 * negative spend, so they net against their category.
 */
export function isSpending(row: Pick<Doc<"spendingTransactions">, "excluded" | "type">): boolean {
  return !row.excluded && !NON_SPENDING_TYPES.includes(row.type);
}

/** The txnDate range of a month. Dates are YYYY-MM-DD, so "-31" is always the end. */
export function monthBounds(month: string): { start: string; end: string } {
  assertMonth(month);
  return { start: `${month}-01`, end: `${month}-31` };
}

export function assertMonth(month: string): void {
  if (!isIsoMonth(month)) throw new ConvexError(`Invalid month "${month}". Expected YYYY-MM.`);
}

/** Every month from `from` to `to`, both included. At most `max` months. */
export function monthsBetween(from: string, to: string, max = 36): string[] {
  assertMonth(from);
  assertMonth(to);
  if (from > to) throw new ConvexError("fromMonth must not be after toMonth.");
  const months: string[] = [];
  for (let month = from; month <= to; month = addMonths(month, 1)) {
    months.push(month);
    if (months.length > max) throw new ConvexError(`At most ${max} months at a time.`);
  }
  return months;
}
