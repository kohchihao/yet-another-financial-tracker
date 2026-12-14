import { addMonths, isIsoMonth } from "@/convex/lib/spending/dates";

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The current month in Singapore time, as YYYY-MM. */
export function currentMonthSgt(now: Date = new Date()): string {
  const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return `${sgt.getUTCFullYear()}-${String(sgt.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Today's date in Singapore time, as YYYY-MM-DD. */
export function todaySgt(now: Date = new Date()): string {
  const sgt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  return sgt.toISOString().slice(0, 10);
}

/** The `?month=` value if it is a valid YYYY-MM, else the fallback. */
export function parseMonthParam(value: string | string[] | undefined, fallback: string): string {
  const text = Array.isArray(value) ? value[0] : value;
  return text && isIsoMonth(text) ? text : fallback;
}

/** "2026-11" → "Nov 2026". */
export function monthLabel(month: string): string {
  const [year, mon] = month.split("-");
  return `${MONTH_NAMES[Number(mon) - 1]} ${year}`;
}

/** "2026-11" → "Nov". */
export function shortMonthLabel(month: string): string {
  return MONTH_NAMES[Number(month.split("-")[1]) - 1];
}

/** "2026-11-03" → "3 Nov". */
export function dayLabel(date: string): string {
  const [, mon, day] = date.split("-");
  return `${Number(day)} ${MONTH_NAMES[Number(mon) - 1]}`;
}

/** The last `count` months ending at `month`, oldest first. */
export function monthRange(month: string, count: number): { fromMonth: string; toMonth: string } {
  return { fromMonth: addMonths(month, -(count - 1)), toMonth: month };
}

/** Months for the picker: `count` months back from `latest`, newest first. */
export function pickerMonths(latest: string, count = 24): string[] {
  return Array.from({ length: count }, (_, i) => addMonths(latest, -i));
}
