import type { Doc } from "../../_generated/dataModel";
import { publicCard } from "../cards";
import type { FlaggedRow } from "./flaggedRows";

// What the statement queries return for one row or one statement.

type Cards = Doc<"cards">[];

/** A row on the Spending page. */
export const spendingRowView = (cards: Cards) => {
  const byId = new Map(cards.map((card) => [card._id, card]));
  return ({ row, flags }: FlaggedRow) => ({
    id: row._id,
    txnDate: row.txnDate,
    description: row.description,
    category: row.category,
    kind: row.kind,
    amountCents: row.amountCents,
    foreign: row.foreign,
    card: { label: byId.get(row.cardId)?.label ?? "", last4: byId.get(row.cardId)?.last4 ?? "" },
    flags,
  });
};

/** A row on the Transactions page and in its CSV export. */
export const transactionRowView = (cards: Cards) => {
  const view = spendingRowView(cards);
  return (flagged: FlaggedRow) => ({
    ...view(flagged),
    postDate: flagged.row.postDate,
    merchantKey: flagged.row.merchantKey,
    excluded: flagged.row.excluded,
  });
};

/** A row as agents see it over MCP (list_spend_rows). */
export const agentRowView = (cards: Cards) => {
  const byId = new Map(cards.map((card) => [card._id, card]));
  return ({ row, flags }: FlaggedRow) => ({
    id: row._id,
    statementId: row.statementId,
    card: publicCard(byId.get(row.cardId)!),
    txnDate: row.txnDate,
    postDate: row.postDate,
    description: row.description,
    merchantKey: row.merchantKey,
    amountCents: row.amountCents,
    kind: row.kind,
    category: row.category,
    foreign: row.foreign,
    excluded: row.excluded,
    flags,
  });
};

/** What was imported for one statement, over all its rows (excluded ones too), whatever the other filters. */
export function statementDetails(statement: Doc<"statements">, flagged: FlaggedRow[]) {
  const rows = flagged.filter(({ row }) => row.statementId === statement._id);
  return {
    sourceKind: statement.source.kind,
    filename: statement.source.filename ?? null,
    periodStart: statement.periodStart,
    periodEnd: statement.periodEnd,
    // For a sheet backfill this was added up from the rows, not read off a statement.
    printedTotalCents: statement.printedTotalCents,
    importedTotalCents: rows.reduce((cents, { row }) => cents + row.amountCents, 0),
    rowCount: rows.length,
  };
}
