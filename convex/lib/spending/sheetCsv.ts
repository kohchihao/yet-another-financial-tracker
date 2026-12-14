import type { TxnType } from "../../spending/validators";
import { isIsoDate, isIsoMonth } from "./dates";
import { merchantKey } from "./merchant";
import { isValidAmount, toCents } from "./money";

/**
 * Reads the Transactions tab of the Google Sheet, exported as CSV.
 * Pure functions: used by scripts/backfill-sheet.ts and the tests.
 */

export const SHEET_HEADERS = [
  "Statement Month",
  "Card",
  "Card last 4",
  "Txn Date",
  "Post Date",
  "Description",
  "Category",
  "Foreign Currency",
  "Foreign Amount",
  "Amount SGD",
  "Type",
] as const;

/** Sheet Type → row type. Payments are card bill payments. */
const TYPE_MAP: Record<string, TxnType> = {
  purchase: "purchase",
  payment: "bill_payment",
  refund: "refund",
  fee: "fee",
  interest: "interest",
};

/** The sheet category for card bill payments and credits. Kept out of spending. */
export const PAYMENT_CREDIT_CATEGORY = "Payment/Credit";

/** Types that count as money out and so should not be negative. */
const MONEY_OUT_TYPES = new Set<TxnType>(["purchase", "fee", "interest"]);

export interface SheetRow {
  /** 1-based line in the CSV, for error messages. */
  line: number;
  statementMonth: string;
  card: string;
  last4?: string;
  txnDate: string;
  postDate?: string;
  description: string;
  merchantKey: string;
  category: string;
  foreignCurrency?: string;
  foreignAmount?: number;
  amountCents: number;
  type: TxnType;
  excluded: boolean;
  /**
   * 0 for the first row in its card + statement month with this date,
   * amount and merchant key, 1 for the second, and so on. Part of the
   * dedupe key, so two real coffees on one day stay two rows.
   */
  occurrence: number;
}

export interface SheetIssue {
  line: number;
  message: string;
}

export interface ParsedSheet {
  rows: SheetRow[];
  /** Rows that could not be read. The backfill stops if there are any. */
  errors: SheetIssue[];
  /** Rows that were read but look odd, such as a negative purchase. */
  warnings: SheetIssue[];
}

/** RFC 4180 CSV: quoted fields, "" inside quotes, CRLF or LF, optional BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.startsWith("﻿") ? text.slice(1) : text;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully empty lines (a trailing newline, blank rows in the export).
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

export function parseSheetCsv(text: string): ParsedSheet {
  const table = parseCsv(text);
  const errors: SheetIssue[] = [];
  const warnings: SheetIssue[] = [];
  const rows: SheetRow[] = [];
  if (table.length === 0) {
    return { rows, errors: [{ line: 1, message: "The file is empty." }], warnings };
  }

  const header = table[0].map((cell) => cell.trim());
  const index = new Map<string, number>();
  for (const name of SHEET_HEADERS) {
    const at = header.indexOf(name);
    if (at === -1) errors.push({ line: 1, message: `Missing column "${name}".` });
    index.set(name, at);
  }
  if (errors.length > 0) return { rows, errors, warnings };

  const cell = (cells: string[], name: (typeof SHEET_HEADERS)[number]) =>
    (cells[index.get(name)!] ?? "").trim();

  for (const [i, cells] of table.slice(1).entries()) {
    const line = i + 2;
    const problems: string[] = [];

    const statementMonth = cell(cells, "Statement Month");
    if (!isIsoMonth(statementMonth)) problems.push(`Statement Month "${statementMonth}" is not YYYY-MM`);

    const card = cell(cells, "Card");
    if (card === "") problems.push("Card is empty");

    const last4 = cell(cells, "Card last 4");
    if (last4 !== "" && !/^\d{4}$/.test(last4)) problems.push("Card last 4 is not 4 digits");

    const txnDate = cell(cells, "Txn Date");
    if (!isIsoDate(txnDate)) problems.push(`Txn Date "${txnDate}" is not YYYY-MM-DD`);

    const postDate = cell(cells, "Post Date");
    if (postDate !== "" && !isIsoDate(postDate)) problems.push(`Post Date "${postDate}" is not YYYY-MM-DD`);

    const description = cell(cells, "Description").replace(/\s+/g, " ");
    if (description === "") problems.push("Description is empty");

    const category = cell(cells, "Category");

    const foreignCurrency = cell(cells, "Foreign Currency").toUpperCase();
    if (foreignCurrency !== "" && !/^[A-Z]{3}$/.test(foreignCurrency)) {
      problems.push(`Foreign Currency "${foreignCurrency}" is not a 3-letter code`);
    }
    const foreignText = cell(cells, "Foreign Amount").replace(/,/g, "");
    const foreignAmount = foreignText === "" ? undefined : Number(foreignText);
    if (foreignAmount !== undefined && !Number.isFinite(foreignAmount)) {
      problems.push(`Foreign Amount "${foreignText}" is not a number`);
    }

    const amountText = cell(cells, "Amount SGD");
    if (!isValidAmount(amountText)) problems.push(`Amount SGD "${amountText}" is not an amount`);

    const typeText = cell(cells, "Type");
    const type = TYPE_MAP[typeText.toLowerCase()];
    if (type === undefined) problems.push(`Type "${typeText}" is not Purchase, Payment, Refund, Fee or Interest`);

    if (problems.length > 0) {
      errors.push({ line, message: problems.join("; ") });
      continue;
    }

    const amountCents = toCents(amountText);
    if (MONEY_OUT_TYPES.has(type) && amountCents < 0) {
      warnings.push({ line, message: `${typeText} with a negative amount (${amountText})` });
    } else if (!MONEY_OUT_TYPES.has(type) && amountCents > 0) {
      warnings.push({ line, message: `${typeText} with a positive amount (${amountText})` });
    }

    rows.push({
      line,
      statementMonth,
      card,
      last4: last4 || undefined,
      txnDate,
      postDate: postDate || undefined,
      description,
      merchantKey: merchantKey(description),
      category,
      foreignCurrency: foreignCurrency || undefined,
      foreignAmount,
      amountCents,
      type,
      excluded: type === "bill_payment" || category === PAYMENT_CREDIT_CATEGORY,
      occurrence: 0,
    });
  }

  return { rows, errors, warnings };
}

export interface SheetGroup {
  card: string;
  last4?: string;
  statementMonth: string;
  periodStart: string;
  periodEnd: string;
  rows: SheetRow[];
}

/**
 * Groups rows by card and statement month. Each group becomes one
 * statement. Rows keep their sheet order.
 */
export function groupSheetRows(rows: SheetRow[]): SheetGroup[] {
  const groups = new Map<string, SheetGroup>();
  const seen = new Map<string, number>();
  for (const sheetRow of rows) {
    const same = [sheetRow.card, sheetRow.statementMonth, sheetRow.txnDate, sheetRow.amountCents, sheetRow.merchantKey].join("\u0000");
    const occurrence = seen.get(same) ?? 0;
    seen.set(same, occurrence + 1);
    const row = { ...sheetRow, occurrence };
    const key = `${row.card}\u0000${row.statementMonth}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        card: row.card,
        last4: row.last4,
        statementMonth: row.statementMonth,
        periodStart: row.txnDate,
        periodEnd: row.txnDate,
        rows: [],
      };
      groups.set(key, group);
    }
    group.last4 ??= row.last4;
    if (row.txnDate < group.periodStart) group.periodStart = row.txnDate;
    if (row.txnDate > group.periodEnd) group.periodEnd = row.txnDate;
    group.rows.push(row);
  }
  return [...groups.values()];
}

/** The fields of a row that importSheetBatch takes (the group carries the rest). */
export function sheetBatchRow(row: SheetRow) {
  return {
    txnDate: row.txnDate,
    ...(row.postDate ? { postDate: row.postDate } : {}),
    description: row.description,
    merchantKey: row.merchantKey,
    category: row.category,
    ...(row.foreignCurrency ? { foreignCurrency: row.foreignCurrency } : {}),
    ...(row.foreignAmount !== undefined ? { foreignAmount: row.foreignAmount } : {}),
    amountCents: row.amountCents,
    type: row.type,
    excluded: row.excluded,
    occurrence: row.occurrence,
  };
}

/** Distinct category names, in first-seen order, for the seed. */
export function sheetCategories(rows: SheetRow[]): string[] {
  return [...new Set(rows.map((row) => row.category).filter((name) => name !== ""))];
}
