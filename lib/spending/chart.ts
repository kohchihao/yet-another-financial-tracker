/**
 * Builds the stacked area chart series from summary.monthlyTotals.
 *
 * Color follows the category, not its rank in one month: the top
 * categories are chosen once over the whole range shown, and each keeps
 * its slot for every month and in the category list beside the chart.
 * Everything else folds into "Other" (grey). Values are SGD dollars for
 * Recharts; a category that nets below zero in a month (refunds) plots
 * as 0 so the stack never folds back on itself.
 */

export const OTHER_KEY = "other";
export const UNCATEGORISED_KEY = "none";
/** Validated categorical slots, see app/globals.css (--spend-1..5). */
export const SERIES_SLOTS = 5;

export interface CategoryTotalInput {
  categoryId: string | null;
  cents: number;
  count: number;
}

export interface MonthTotalsInput {
  month: string;
  totalCents: number;
  categories: CategoryTotalInput[];
}

export interface SeriesKey {
  /** Recharts dataKey: a category id, "none" or "other". */
  key: string;
  label: string;
  /** CSS color value, e.g. "var(--spend-1)". */
  color: string;
}

export type ChartRow = { month: string } & Record<string, number | string>;

export function seriesColor(slot: number | null): string {
  return slot === null ? "var(--spend-other)" : `var(--spend-${slot + 1})`;
}

export function categoryKey(categoryId: string | null): string {
  return categoryId ?? UNCATEGORISED_KEY;
}

/** Category ids (or "none") ranked by spend over the range, largest first. */
export function topCategoryKeys(months: MonthTotalsInput[], limit = SERIES_SLOTS): string[] {
  const totals = new Map<string, number>();
  for (const month of months) {
    for (const entry of month.categories) {
      const key = categoryKey(entry.categoryId);
      totals.set(key, (totals.get(key) ?? 0) + entry.cents);
    }
  }
  return [...totals.entries()]
    .filter(([, cents]) => cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key]) => key);
}

export function buildChartSeries(
  months: MonthTotalsInput[],
  names: ReadonlyMap<string, string>,
  limit = SERIES_SLOTS,
): { series: SeriesKey[]; rows: ChartRow[]; slots: Map<string, number> } {
  const top = topCategoryKeys(months, limit);
  const slots = new Map(top.map((key, slot) => [key, slot]));
  const series: SeriesKey[] = top.map((key, slot) => ({
    key,
    label: key === UNCATEGORISED_KEY ? "Uncategorised" : (names.get(key) ?? "Unknown"),
    color: seriesColor(slot),
  }));

  let hasOther = false;
  const rows = months.map((month) => {
    const row: ChartRow = { month: month.month };
    for (const key of top) row[key] = 0;
    let other = 0;
    for (const entry of month.categories) {
      const key = categoryKey(entry.categoryId);
      if (slots.has(key)) row[key] = Math.max(0, entry.cents) / 100;
      else other += entry.cents;
    }
    if (other > 0) hasOther = true;
    row[OTHER_KEY] = Math.max(0, other) / 100;
    return row;
  });

  if (hasOther) series.push({ key: OTHER_KEY, label: "Other", color: seriesColor(null) });
  return { series, rows, slots };
}
