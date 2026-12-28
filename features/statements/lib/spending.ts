import { isFeeKind, isOutgoingKind, type Category, type RowKind } from "./schema";

export type SpendRow = {
  txnDate: string;
  cardId: string;
  category: Category;
  kind: RowKind;
  amountCents: number;
  excluded: boolean;
};

export type SpendingSummary = {
  month: string;
  outgoingCents: number;
  previousMonthCents: number;
  changeCents: number;
  // Mean over the months in the 12 ending with `month` that have any
  // outgoing, rounded to the nearest cent; null when none do.
  twelveMonthAvgCents: number | null;
  byCategory: Partial<Record<Category, number>>;
  byCard: Record<string, number>;
  feesCents: number;
};

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Counts as spending. Every total uses this, so payments, refunds and cashback are left out like excluded rows. */
export const isOutgoing = (row: Pick<SpendRow, "kind" | "excluded">) => !row.excluded && isOutgoingKind(row.kind);

/** Outgoing cents per card for each of `months` (the stacked chart), by transaction month. */
export function outgoingByCard(rows: SpendRow[], months: string[]) {
  const points = months.map((month) => ({ month, byCard: {} as Record<string, number> }));
  const index = new Map(points.map((point) => [point.month, point]));
  for (const row of rows) {
    const point = index.get(row.txnDate.slice(0, 7));
    if (point && isOutgoing(row)) {
      point.byCard[row.cardId] = (point.byCard[row.cardId] ?? 0) + row.amountCents;
    }
  }
  return points;
}

// "Outgoing" is purchases, fees and interest that aren't excluded, bucketed
// by transaction month. Payments, refunds and cashback never count.
export function spendingSummary(rows: SpendRow[], month: string): SpendingSummary {
  const byMonth = new Map<string, number>();
  const byCategory: Partial<Record<Category, number>> = {};
  const byCard: Record<string, number> = {};
  let feesCents = 0;
  for (const row of rows) {
    if (!isOutgoing(row)) continue;
    const rowMonth = row.txnDate.slice(0, 7);
    byMonth.set(rowMonth, (byMonth.get(rowMonth) ?? 0) + row.amountCents);
    if (rowMonth !== month) continue;
    byCategory[row.category] = (byCategory[row.category] ?? 0) + row.amountCents;
    byCard[row.cardId] = (byCard[row.cardId] ?? 0) + row.amountCents;
    if (isFeeKind(row.kind)) feesCents += row.amountCents;
  }

  const outgoingCents = byMonth.get(month) ?? 0;
  const previousMonthCents = byMonth.get(addMonths(month, -1)) ?? 0;
  const window = Array.from({ length: 12 }, (_, i) => byMonth.get(addMonths(month, -i))).filter(
    (cents) => cents !== undefined,
  );
  const twelveMonthAvgCents =
    window.length === 0 ? null : Math.round(window.reduce((a, b) => a + b, 0) / window.length);

  return {
    month,
    outgoingCents,
    previousMonthCents,
    changeCents: outgoingCents - previousMonthCents,
    twelveMonthAvgCents,
    byCategory,
    byCard,
    feesCents,
  };
}
