import { ConvexError } from "convex/values";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

/** True for a real calendar date in YYYY-MM-DD form. */
export function isIsoDate(value: string): boolean {
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
  );
}

/** True for YYYY-MM with a month from 01 to 12. */
export function isIsoMonth(value: string): boolean {
  const match = MONTH_RE.exec(value);
  if (!match) return false;
  const month = Number(match[2]);
  return month >= 1 && month <= 12;
}

/** "2026-11-03" → "2026-11". Throws on a bad date. */
export function monthOf(date: string): string {
  if (!isIsoDate(date)) {
    throw new ConvexError(`Invalid date "${date}". Expected YYYY-MM-DD.`);
  }
  return date.slice(0, 7);
}

/** Adds whole months: addMonths("2026-01", -1) → "2025-12". */
export function addMonths(month: string, delta: number): string {
  if (!isIsoMonth(month)) {
    throw new ConvexError(`Invalid month "${month}". Expected YYYY-MM.`);
  }
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  const year = Math.floor(index / 12);
  const mon = (index % 12) + 1;
  return `${year.toString().padStart(4, "0")}-${mon.toString().padStart(2, "0")}`;
}
