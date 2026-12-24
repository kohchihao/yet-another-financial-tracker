import { merchantKey } from "./flags";
import { parseCents } from "./money";
import {
  INCOMING_KINDS,
  type RowKind,
  type StatementInput,
  type StatementRowInput,
} from "./schema";

export type ParsedRow = Omit<StatementRowInput, "amount"> & {
  amountCents: number;
  merchantKey: string;
};

export type AmountProblem = {
  path: string;
  value: string;
  reason: "format" | "sign";
};

export type ValidationResult =
  | { ok: true; printedTotalCents: number; rows: ParsedRow[] }
  | { ok: false; error: "invalid_amount"; problems: AmountProblem[] }
  | {
      ok: false;
      error: "period_mismatch";
      reason: "month" | "order" | "too_long";
      days: number;
    }
  | { ok: false; error: "row_out_of_period"; rows: { index: number; txnDate: string }[] }
  | { ok: false; error: "total_mismatch"; expected: number; parsed: number; diff: number };

const MAX_PERIOD_DAYS = 45;
const EARLY_ROW_DAYS = 7;

function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

const INCOMING = new Set<RowKind>(INCOMING_KINDS);

// Checks a schema-valid statement. Cents are signed: + = money out, so
// payments, refunds and cashback must not be positive and the rest must not
// be negative. The first failing check is returned, with every offending row.
export function validateStatement(input: StatementInput): ValidationResult {
  const problems: AmountProblem[] = [];
  const printedTotalCents = parseCents(input.printedTotal);
  if (printedTotalCents === null) {
    problems.push({ path: "printedTotal", value: input.printedTotal, reason: "format" });
  }
  const rows = input.rows.map(({ amount, ...row }, index): ParsedRow => {
    const amountCents = parseCents(amount);
    const path = `rows[${index}].amount`;
    if (amountCents === null) problems.push({ path, value: amount, reason: "format" });
    else if (INCOMING.has(row.kind) ? amountCents > 0 : amountCents < 0) {
      problems.push({ path, value: amount, reason: "sign" });
    }
    return { ...row, amountCents: amountCents ?? 0, merchantKey: merchantKey(row.description) };
  });
  if (printedTotalCents === null || problems.length > 0) {
    return { ok: false, error: "invalid_amount", problems };
  }

  const start = dayNumber(input.periodStart);
  const end = dayNumber(input.periodEnd);
  const days = end - start;
  if (input.periodEnd.slice(0, 7) !== input.statementMonth) {
    return { ok: false, error: "period_mismatch", reason: "month", days };
  }
  if (days < 0) return { ok: false, error: "period_mismatch", reason: "order", days };
  if (days > MAX_PERIOD_DAYS) {
    return { ok: false, error: "period_mismatch", reason: "too_long", days };
  }

  const outside = rows
    .map((row, index) => ({ index, txnDate: row.txnDate }))
    .filter(({ txnDate }) => {
      const day = dayNumber(txnDate);
      return day < start - EARLY_ROW_DAYS || day > end;
    });
  if (outside.length > 0) return { ok: false, error: "row_out_of_period", rows: outside };

  const parsed = rows.reduce((sum, row) => sum + row.amountCents, 0);
  if (parsed !== printedTotalCents) {
    return {
      ok: false,
      error: "total_mismatch",
      expected: printedTotalCents,
      parsed,
      diff: printedTotalCents - parsed,
    };
  }
  return { ok: true, printedTotalCents, rows };
}
