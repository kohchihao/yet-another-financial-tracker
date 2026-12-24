import type { Flag } from "./schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sgd = new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 421890 -> "S$4,218.90"; negatives get a minus sign: "−S$378.15". */
export function formatSgd(cents: number): string {
  return `${cents < 0 ? "−" : ""}S$${sgd.format(Math.abs(cents) / 100)}`;
}

/** "UOB PPV ··4821". */
export const cardName = ({ label, last4 }: { label: string; last4: string }) => `${label} ··${last4}`;

/** "2026-12" -> "Dec"; with year: "Dec 2026". */
export function monthLabel(month: string, withYear = false): string {
  const [y, m] = month.split("-");
  const name = MONTHS[Number(m) - 1];
  return withYear ? `${name} ${y}` : name;
}

/** "2026-12-09" -> "09 Dec". */
export function dayLabel(date: string): string {
  return `${date.slice(8, 10)} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
}

/** "16 Nov – 15 Dec 2026"; both years when they differ: "16 Dec 2025 – 15 Jan 2026". */
export function periodLabel(start: string, end: string): string {
  const [startYear, endYear] = [start.slice(0, 4), end.slice(0, 4)];
  return `${dayLabel(start)}${startYear === endYear ? "" : ` ${startYear}`} – ${dayLabel(end)} ${endYear}`;
}

/** { currency: "USD", amountMinor: 31200 } -> "USD 312.00", using the currency's own decimals. */
export function formatForeign({ currency, amountMinor }: { currency: string; amountMinor: number }): string {
  const digits =
    new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  return `${currency} ${(amountMinor / 10 ** digits).toLocaleString("en-SG", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

export const FLAG_LABELS: Record<Flag, string> = {
  price_up: "Price up",
  fx_fee: "FX fee",
  new_merchant: "New merchant",
  possible_duplicate: "Possible duplicate",
};
