import { ConvexError } from "convex/values";

/**
 * Money helpers. All amounts are integer SGD cents. Parsing works on the
 * string as printed, so no float maths can add rounding errors.
 */

// Optional sign, digits with optional thousands commas, optional 1-2 decimals.
const AMOUNT_RE = /^([+-])?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses an amount as printed on a statement into integer cents.
 *
 *   toCents("1,234.50") → 123450
 *   toCents("-12.3")    → -1230
 *   toCents("7")        → 700
 *
 * Accepts a leading "S$" or "$" and an optional sign. Throws a ConvexError
 * for anything else (more than 2 decimals, bad commas, letters, empty).
 */
export function toCents(input: string): number {
  const cleaned = input.trim().replace(/^([+-])?\s*S?\$\s*/i, "$1");
  const match = AMOUNT_RE.exec(cleaned);
  if (!match) {
    throw new ConvexError(`Invalid amount "${input}". Use the amount as printed, e.g. 1,234.50`);
  }
  const [, sign, whole, fraction = ""] = match;
  const cents =
    Number.parseInt(whole.replace(/,/g, ""), 10) * 100 +
    Number.parseInt(fraction.padEnd(2, "0") || "0", 10);
  if (!Number.isSafeInteger(cents)) {
    throw new ConvexError(`Amount "${input}" is too large.`);
  }
  return sign === "-" ? -cents : cents;
}

/** True when `toCents` accepts the string. */
export function isValidAmount(input: string): boolean {
  try {
    toCents(input);
    return true;
  } catch {
    return false;
  }
}

/** Throws unless `cents` is a safe integer. Use on numbers from callers. */
export function assertCents(cents: number, label = "amount"): void {
  if (!Number.isSafeInteger(cents)) {
    throw new ConvexError(`${label} must be a whole number of cents.`);
  }
}

/**
 * Formats cents as SGD with 2 decimals.
 *
 *   formatSgd(123450)  → "S$1,234.50"
 *   formatSgd(-1230)   → "-S$12.30"
 *   formatSgd(-1230, { signDisplay: "never" }) → "S$12.30"
 */
export function formatSgd(
  cents: number,
  options: { signDisplay?: "auto" | "never" } = {},
): string {
  assertCents(cents);
  const negative = cents < 0 && options.signDisplay !== "never";
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = (abs % 100).toString().padStart(2, "0");
  return `${negative ? "-" : ""}S$${whole}.${fraction}`;
}

/** Sums cents. Throws if the result is not a safe integer. */
export function sumCents(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    assertCents(value);
    total += value;
  }
  assertCents(total, "total");
  return total;
}
