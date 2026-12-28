import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { toCsv } from "@/features/statements/lib/csv";
import { cardName, monthLabel, periodLabel } from "@/features/statements/lib/format";
import { toCsvCells } from "@/features/statements/lib/rowView";
import { CATEGORIES, type RowKind } from "@/features/statements/lib/schema";
import type { Sort } from "./filterState";

// Text for the Transactions page, worked out from the query result. No state.

export type TransactionsData = NonNullable<FunctionReturnType<typeof api.statements.transactions>>;
type ExportRow = NonNullable<FunctionReturnType<typeof api.statements.exportTransactions>>[number];
type Money = (cents: number) => string;

export const KIND_LABELS: Record<RowKind, string> = {
  purchase: "Purchase",
  fee: "Fee",
  interest: "Interest",
  payment: "Payment",
  refund: "Refund",
  cashback: "Cashback",
};

/** `label` is the desktop caption, `short` the mobile sort chip. */
export const SORTS: { value: Sort; label: string; short: string }[] = [
  { value: "date_desc", label: "Sorted by date, newest first", short: "Newest first" },
  { value: "date_asc", label: "Sorted by date, oldest first", short: "Oldest first" },
  { value: "amount_desc", label: "Sorted by amount, largest first", short: "Largest first" },
  { value: "amount_asc", label: "Sorted by amount, smallest first", short: "Smallest first" },
];

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const categoryOptions = (none: string) => [
  { value: "", label: none },
  ...CATEGORIES.map((c) => ({ value: c as string, label: c as string })),
];

export function filterOptions(data: Pick<TransactionsData, "months" | "cards" | "statements">) {
  const cardNames = new Map(data.cards.map((card) => [card.id, cardName(card)]));
  return {
    monthOptions: [
      { value: "", label: "All months" },
      ...data.months.map((value) => ({ value, label: monthLabel(value, true) })),
    ],
    cardOptions: [
      { value: "", label: "All cards" },
      ...data.cards.map((card) => ({ value: card.id as string, label: cardName(card) })),
    ],
    statementOptions: [
      { value: "", label: "All statements" },
      ...data.statements.map(({ id, cardId, month }) => ({
        value: id as string,
        label: `${monthLabel(month, true)} · ${cardNames.get(cardId) ?? ""}`,
      })),
    ],
    categoryOptions: categoryOptions("All categories"),
  };
}

/** What was imported for the selected statement, to check against the original file. */
export function statementView(details: NonNullable<TransactionsData["statement"]>, money: Money) {
  const difference = details.importedTotalCents - details.printedTotalCents;
  return {
    file: details.filename ?? "No file name saved",
    period: periodLabel(details.periodStart, details.periodEnd),
    rows: String(details.rowCount),
    charges: money(details.chargesCents),
    credits: money(details.importedTotalCents - details.chargesCents),
    // A sheet backfill's total was added up from its rows, so comparing the two proves nothing.
    printedTotal: details.sourceKind === "pdf" ? money(details.printedTotalCents) : null,
    matches: difference === 0,
    difference: money(difference),
  };
}

/** "transactions.csv", with the statement's card and month, or the month, when filtered by one. */
export function exportFilename(
  data: Pick<TransactionsData, "cards" | "statements">,
  { statementId, month }: { statementId?: string; month?: string },
) {
  const statement = data.statements.find(({ id }) => id === statementId);
  const last4 = data.cards.find(({ id }) => id === statement?.cardId)?.last4;
  const suffix = statement ? `-statement-${last4}-${statement.month}` : month ? `-${month}` : "";
  return `transactions${suffix}.csv`;
}

export const transactionsCsv = (rows: Omit<ExportRow, "id">[]) =>
  toCsv(
    ["Txn date", "Post date", "Description", "Category", "Type", "Card", "Amount SGD", "Foreign", "Flags", "Excluded"],
    rows.map((row) => {
      const { card, amount, foreign, flags } = toCsvCells(row);
      return [
        row.txnDate,
        row.postDate ?? "",
        row.description,
        row.category,
        KIND_LABELS[row.kind],
        card,
        amount,
        foreign,
        flags,
        row.excluded ? "yes" : "",
      ];
    }),
  );
