import { createHash } from "node:crypto";
import { parseCents } from "./money";
import {
  CATEGORIES,
  statementRowSchema,
  type Category,
  type RowKind,
  type StatementInput,
  type StatementRowInput,
} from "./schema";

// One-time backfill of the Google Sheet export (scripts/backfill-sheet.ts).
// Turns the CSV into statement payloads for statements.importStatement, which
// runs the same checks as an MCP import. Pure: no I/O, no Convex.

export const SHEET_HEADER = [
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
type SheetColumn = (typeof SHEET_HEADER)[number];
type SheetRecord = Record<SheetColumn, string>;

// Sheet category -> app category. Anything not listed maps to Other.
export const CATEGORY_MAP: Record<string, Category> = {
  Dining: "Dining",
  Groceries: "Groceries",
  Transport: "Transport",
  Shopping: "Shopping",
  Travel: "Travel",
  Fees: "Fees",
  Other: "Other",
  "Online/Subscriptions": "Subscriptions",
  "Utilities/Telco": "Bills",
  Insurance: "Insurance",
  "Payment/Credit": "Other", // card payments and credits; they are not spending
};

// Sheet Type -> row kind. Unknown types skip the row.
export const TYPE_MAP: Record<string, RowKind> = {
  Purchase: "purchase",
  Fee: "fee",
  Interest: "interest",
  Payment: "payment",
  Refund: "refund",
  Cashback: "cashback",
};

export function mapCategory(sheetCategory: string): Category {
  const mapped = CATEGORY_MAP[sheetCategory.trim()];
  if (mapped) return mapped;
  return (CATEGORIES as readonly string[]).includes(sheetCategory.trim())
    ? (sheetCategory.trim() as Category)
    : "Other";
}

/**
 * The row kind for a sheet Type and signed amount (+ = money out). A negative
 * Fee is a fee reversal: money back to the card, so it loads as a refund (its
 * category stays as mapped, usually Fees). Every other sign mismatch is left
 * for validateStatement to reject.
 */
export function mapKind(sheetType: string, amountCents: number): { kind: RowKind; feeReversal: boolean } | null {
  const kind = TYPE_MAP[sheetType.trim()];
  if (!kind) return null;
  if (kind === "fee" && amountCents < 0) return { kind: "refund", feeReversal: true };
  return { kind, feeReversal: false };
}

/** "Citi PremierMiles" -> issuer "Citi", product "PremierMiles". */
export function parseCardName(card: string): { issuer: string; product: string } {
  const [issuer, ...rest] = card.trim().split(/\s+/);
  return { issuer: issuer ?? "", product: rest.join(" ") };
}

/** RFC 4180: quoted fields may hold commas, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => !(r.length === 1 && r[0].trim() === ""));
}

const DAY_MS = 86_400_000;
const MAX_PERIOD_DAYS = 45; // validateStatement's limit
const toDay = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** "-1234" -> "-12.34". */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/**
 * The sheet has no statement period, so one is derived that fits
 * validateStatement: periodEnd is the latest txnDate, moved into the
 * statement month if it falls outside it (the 1st if earlier, the last day if
 * later); periodStart is the earliest txnDate, but no more than 45 days
 * before periodEnd. Rows up to 7 days before periodStart still pass, so a
 * group passes when its txnDates sit within 52 days before periodEnd.
 */
export function derivePeriod(statementMonth: string, txnDates: string[]): { periodStart: string; periodEnd: string } {
  const [y, m] = statementMonth.split("-").map(Number);
  const monthStart = toDay(`${statementMonth}-01`);
  const monthEnd = Date.UTC(y, m, 0) / DAY_MS;
  const days = txnDates.map(toDay);
  const end = Math.min(Math.max(Math.max(...days), monthStart), monthEnd);
  const start = Math.max(Math.min(...days), end - MAX_PERIOD_DAYS);
  return { periodStart: fromDay(Math.min(start, end)), periodEnd: fromDay(end) };
}

/** Per-group sha256: the file's hash plus month and card, so groups differ and a rerun repeats them. */
export function groupSha256(fileSha256: string, statementMonth: string, issuer: string, last4: string): string {
  return createHash("sha256")
    .update(`sheet-backfill\n${fileSha256}\n${statementMonth}\n${issuer}\n${last4}`)
    .digest("hex");
}

export type SkippedRow = { line: number; reason: string };
export type PlannedStatement = {
  label: string; // the sheet's Card value, e.g. "UOB PPV"
  product: string;
  lines: number[]; // CSV line numbers (header = 1) of the group's rows
  payload: StatementInput;
};
export type BackfillPlan = {
  fileSha256: string;
  dataRows: number;
  statements: PlannedStatement[];
  skipped: SkippedRow[];
  categories: Record<string, { mappedTo: Category; rows: number }>;
  types: Record<string, { mappedTo: RowKind | "skipped"; rows: number }>;
  feeReversals: number;
};

export function planBackfill(csvText: string, filename?: string): BackfillPlan {
  const fileSha256 = createHash("sha256").update(csvText).digest("hex");
  const [header, ...records] = parseCsv(csvText);
  const missing = SHEET_HEADER.filter((col) => !header?.map((h) => h.trim()).includes(col));
  if (!header || missing.length > 0) throw new Error(`CSV header is missing: ${missing.join(", ")}`);
  const index = new Map(header.map((h, i) => [h.trim(), i]));

  const skipped: SkippedRow[] = [];
  const categories: BackfillPlan["categories"] = {};
  const types: BackfillPlan["types"] = {};
  let feeReversals = 0;
  const groups = new Map<string, Omit<PlannedStatement, "payload"> & { rows: StatementRowInput[] }>();

  records.forEach((cells, i) => {
    const line = i + 2;
    const rec = Object.fromEntries(
      SHEET_HEADER.map((col) => [col, (cells[index.get(col)!] ?? "").trim()]),
    ) as SheetRecord;
    const skip = (reason: string) => skipped.push({ line, reason });

    const sheetType = rec.Type;
    const amountCents = parseCents(rec["Amount SGD"]);
    const kind = amountCents === null ? null : mapKind(sheetType, amountCents);
    types[sheetType] ??= { mappedTo: TYPE_MAP[sheetType] ?? "skipped", rows: 0 };
    types[sheetType].rows++;
    const category = mapCategory(rec.Category);
    categories[rec.Category] ??= { mappedTo: category, rows: 0 };
    categories[rec.Category].rows++;

    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(rec["Statement Month"])) return skip("invalid Statement Month");
    const { issuer, product } = parseCardName(rec.Card);
    if (!issuer) return skip("blank Card");
    if (!/^\d{4}$/.test(rec["Card last 4"])) return skip("invalid Card last 4");
    if (amountCents === null) return skip("invalid Amount SGD");
    if (!kind) return skip("unknown Type");

    let foreign: StatementRowInput["foreign"];
    if (rec["Foreign Currency"] || rec["Foreign Amount"]) {
      const minor = parseCents(rec["Foreign Amount"].replace(/^-/, ""));
      if (!/^[A-Z]{3}$/.test(rec["Foreign Currency"]) || !minor) return skip("invalid foreign amount");
      foreign = { currency: rec["Foreign Currency"], amountMinor: minor };
    }
    const row = statementRowSchema.safeParse({
      txnDate: rec["Txn Date"],
      ...(rec["Post Date"] ? { postDate: rec["Post Date"] } : {}),
      description: rec.Description,
      amount: formatCents(amountCents),
      kind: kind.kind,
      ...(foreign ? { foreign } : {}),
      category,
    });
    if (!row.success) return skip(`invalid ${row.error.issues.map((issue) => issue.path.join(".")).join(", ")}`);
    if (kind.feeReversal) feeReversals++;

    const key = `${rec["Statement Month"]}|${issuer}|${rec["Card last 4"]}`;
    if (!groups.has(key)) {
      groups.set(key, { label: rec.Card, product, lines: [], rows: [] });
    }
    const group = groups.get(key)!;
    group.lines.push(line);
    group.rows.push(row.data);
  });

  const statements = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, { rows, ...group }]): PlannedStatement => {
      const [statementMonth, issuer, last4] = key.split("|");
      const total = rows.reduce((sum, r) => sum + parseCents(r.amount)!, 0);
      return {
        ...group,
        payload: {
          card: { issuer, last4 },
          statementMonth,
          ...derivePeriod(
            statementMonth,
            rows.map((r) => r.txnDate),
          ),
          printedTotal: formatCents(total),
          source: {
            kind: "sheet",
            sha256: groupSha256(fileSha256, statementMonth, issuer, last4),
            ...(filename ? { filename } : {}),
          },
          rows,
        },
      };
    });

  return { fileSha256, dataRows: records.length, statements, skipped, categories, types, feeReversals };
}
