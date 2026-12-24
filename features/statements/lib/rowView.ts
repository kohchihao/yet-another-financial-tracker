import { csvAmount } from "./csv";
import { cardName, dayLabel, FLAG_LABELS, formatForeign } from "./format";
import { OUTGOING_KINDS, type Category, type Flag, type RowKind } from "./schema";

/** The parts of a statement row that Spending and Transactions both show. */
export interface StatementRow {
  txnDate: string;
  description: string;
  category: Category;
  kind: RowKind;
  amountCents: number;
  foreign?: { currency: string; amountMinor: number };
  card: { label: string; last4: string };
  flags: Flag[];
}

/** Fees and interest: money out that isn't a purchase. */
const isFee = (kind: RowKind) => kind !== "purchase" && (OUTGOING_KINDS as readonly RowKind[]).includes(kind);

/** Display text for one row. `money` formats cents, and hides them in privacy mode. */
export const toRowView = (row: StatementRow, money: (cents: number) => string) => ({
  date: dayLabel(row.txnDate),
  description: row.description,
  foreign: row.foreign ? formatForeign(row.foreign) : null,
  category: row.category,
  card: cardName(row.card),
  amount: money(row.amountCents),
  isFee: isFee(row.kind),
});

/** The cells both CSV exports share; each page picks its own columns and order. */
export const toCsvCells = (row: StatementRow) => ({
  card: `${row.card.label} ${row.card.last4}`,
  amount: csvAmount(row.amountCents),
  foreign: row.foreign ? formatForeign(row.foreign) : "",
  flags: row.flags.map((flag) => FLAG_LABELS[flag]).join("; "),
});
