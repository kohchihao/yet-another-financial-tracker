import { SHEET_HEADERS } from "@/convex/lib/spending/sheetCsv";
import type { TxnType } from "@/convex/spending/validators";

/** The sheet's Type column for each row type. The backfill reads the first five back. */
const TYPE_TEXT: Record<TxnType, string> = {
  purchase: "Purchase",
  bill_payment: "Payment",
  refund: "Refund",
  fee: "Fee",
  interest: "Interest",
  cashback: "Cashback",
  own_transfer: "Own transfer",
  income: "Income",
};

export interface ExportRow {
  statementMonth: string | null;
  sourceName: string;
  last4?: string;
  txnDate: string;
  postDate?: string;
  description: string;
  categoryName: string | null;
  foreignCurrency?: string;
  foreignAmount?: number;
  amountCents: number;
  type: TxnType;
}

function cell(value: string): string {
  return /[",\n\r]/.test(value) || (/^[=+\-@]/.test(value) && !/^-?\d/.test(value))
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

/** Cents to "1234.50" / "-12.00", with no float maths. */
export function centsToAmount(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** CSV in the Google Sheet's column order, so it can be pasted back into the sheet. */
export function exportSpendingCsv(rows: ExportRow[]): string {
  const lines = [SHEET_HEADERS.join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.statementMonth ?? "",
        row.sourceName,
        row.last4 ?? "",
        row.txnDate,
        row.postDate ?? "",
        row.description,
        row.categoryName ?? "",
        row.foreignCurrency ?? "",
        row.foreignAmount === undefined ? "" : String(row.foreignAmount),
        centsToAmount(row.amountCents),
        TYPE_TEXT[row.type],
      ]
        .map(cell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}
