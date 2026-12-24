import type { Category, Flag, RowKind } from "./schema";

// Same merchant across months and branches: uppercase, drop the " · branch"
// suffix, turn punctuation other than & . ' into spaces, and drop trailing
// tokens with digits (reference codes such as "SPOTIFY P0B1C2").
export function merchantKey(description: string): string {
  const tokens = description
    .toUpperCase()
    .split(" · ")[0]
    .replace(/[^A-Z0-9&.']+/g, " ")
    .trim()
    .split(" ");
  while (tokens.length > 1 && /\d/.test(tokens[tokens.length - 1])) tokens.pop();
  return tokens.join(" ");
}

export type FlagRow = {
  cardId: string;
  txnDate: string;
  description: string;
  merchantKey: string;
  amountCents: number;
  kind: RowKind;
  category: Category;
};

const FX_FEE = /\b(FOREIGN|FX|OVERSEAS|CROSS[- ]?BORDER)\b/i;

// Flags for `rows`, index-aligned. `history` is the user's earlier rows (not
// including `rows`): it decides new_merchant and price_up.
// - fx_fee: a fee whose description names a foreign/FX charge.
// - new_merchant: a purchase from a merchant with no earlier purchase.
// - price_up: a subscription charged more than its last earlier charge.
// - possible_duplicate: same card, date, merchant and amount as an earlier
//   row in `rows`; the first one stays unflagged.
export function deriveFlags(rows: FlagRow[], history: FlagRow[]): Flag[][] {
  const lastCharge = new Map<string, FlagRow>();
  for (const row of [...history].sort((a, b) => a.txnDate.localeCompare(b.txnDate))) {
    if (row.kind === "purchase") lastCharge.set(row.merchantKey, row);
  }
  const seen = new Set<string>();
  return rows.map((row) => {
    const flags: Flag[] = [];
    if (row.kind === "fee" && FX_FEE.test(row.description)) flags.push("fx_fee");
    if (row.kind === "purchase") {
      const last = lastCharge.get(row.merchantKey);
      if (!last) flags.push("new_merchant");
      else if (row.category === "Subscriptions" && row.amountCents > last.amountCents) {
        flags.push("price_up");
      }
    }
    const key = [row.cardId, row.txnDate, row.merchantKey, row.amountCents].join("|");
    if (seen.has(key)) flags.push("possible_duplicate");
    seen.add(key);
    return flags;
  });
}
