// Signed decimal string -> integer cents, without floating point. Accepts an
// optional leading "-", thousands commas in groups of three, and at most two
// decimals ("12", "12.4", "1,642.35", "-1,480.00"). Anything else, including
// a third decimal, returns null rather than being rounded.
const AMOUNT = /^(-)?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$/;

export function parseCents(amount: string): number | null {
  const match = AMOUNT.exec(amount);
  if (!match) return null;
  const [, minus, whole, fraction = ""] = match;
  const cents = Number(whole.replaceAll(",", "")) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return minus && cents !== 0 ? -cents : cents;
}
