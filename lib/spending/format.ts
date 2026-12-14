/** Display helpers shared by the spending pages. No React here. */

/** "Citi Rewards •• 1937", or the bare name when the last 4 is unknown. */
export function sourceLabel(source: { name: string; last4?: string } | undefined): string {
  if (!source) return "Unknown card";
  return source.last4 ? `${source.name} •• ${source.last4}` : source.name;
}

/** "+12.3%" / "−4.0%"; null when there is nothing to compare with. */
export function formatChangeRatio(ratio: number | null): string | null {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  const pct = (ratio * 100).toFixed(1);
  return ratio >= 0 ? `+${pct}%` : `−${pct.slice(1)}%`;
}

/** Compact axis label: 1234 → "S$1.2k". Dollars in, not cents. */
export function compactSgd(dollars: number): string {
  if (Math.abs(dollars) >= 1000) return `S$${(dollars / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `S$${Math.round(dollars)}`;
}

export const FLAG_LABELS: Record<string, string> = {
  uncategorised: "No category",
  new_merchant: "New merchant",
  possible_duplicate: "Possible duplicate",
  fx_fee: "FX fee",
  price_change: "Price change",
};
