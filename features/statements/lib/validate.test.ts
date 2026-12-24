import { expect, test } from "vitest";
import { statementSchema, type StatementInput } from "./schema";
import { validateStatement } from "./validate";

// UOB PPV, December: 148.00 + 3,001.85 + 12.40 - 1,480.00 - 39.90 = 1,642.35
function statement(overrides: Partial<StatementInput> = {}): StatementInput {
  return {
    card: { issuer: "UOB", last4: "4821" },
    statementMonth: "2026-12",
    periodStart: "2026-11-16",
    periodEnd: "2026-12-15",
    printedTotal: "1,642.35",
    source: { kind: "pdf", sha256: "a".repeat(64), filename: "uob-2026-12.pdf" },
    rows: [
      {
        txnDate: "2026-12-07",
        postDate: "2026-12-08",
        description: "KAIZEN STUDIOS PTE LTD",
        amount: "148.00",
        kind: "purchase",
        category: "Shopping",
      },
      {
        txnDate: "2026-12-03",
        description: "SHOPEE SINGAPORE MP",
        amount: "3,001.85",
        kind: "purchase",
        category: "Shopping",
      },
      {
        txnDate: "2026-12-12",
        description: "GRAB* RIDES SINGAPORE",
        amount: "12.40",
        kind: "purchase",
        category: "Transport",
      },
      {
        txnDate: "2026-12-04",
        description: "PAYMENT - THANK YOU",
        amount: "-1,480.00",
        kind: "payment",
        category: "Other",
      },
      {
        txnDate: "2026-12-08",
        description: "UNIQLO ION · REFUND",
        amount: "-39.90",
        kind: "refund",
        category: "Shopping",
      },
    ],
    ...overrides,
  };
}

test("the fixture is schema-valid and passes", () => {
  expect(statementSchema.safeParse(statement()).success).toBe(true);
  const result = validateStatement(statement());
  expect(result.ok).toBe(true);
  if (!result.ok) return;
  expect(result.printedTotalCents).toBe(164235);
  expect(result.rows.map((row) => row.amountCents)).toEqual([14800, 300185, 1240, -148000, -3990]);
  expect(result.rows[2].merchantKey).toBe("GRAB RIDES SINGAPORE");
  expect(result.rows[0]).not.toHaveProperty("amount");
});

test("total mismatch reports expected, parsed and diff (off by S$12.40)", () => {
  const input = statement();
  input.rows.splice(2, 1);
  expect(validateStatement(input)).toEqual({
    ok: false,
    error: "total_mismatch",
    expected: 164235,
    parsed: 162995,
    diff: 1240,
  });
});

test("invalid amounts list every offending field", () => {
  const input = statement({ printedTotal: "1642.355" });
  input.rows[1].amount = "3,001.8.5";
  input.rows[3].amount = "1,480.00";
  input.rows[0].amount = "-148.00";
  expect(validateStatement(input)).toEqual({
    ok: false,
    error: "invalid_amount",
    problems: [
      { path: "printedTotal", value: "1642.355", reason: "format" },
      { path: "rows[0].amount", value: "-148.00", reason: "sign" },
      { path: "rows[1].amount", value: "3,001.8.5", reason: "format" },
      { path: "rows[3].amount", value: "1,480.00", reason: "sign" },
    ],
  });
});

test("statementMonth must be periodEnd's month", () => {
  expect(validateStatement(statement({ statementMonth: "2031-03" }))).toEqual({
    ok: false,
    error: "period_mismatch",
    reason: "month",
    days: 29,
  });
});

test("period is at most 45 days and not reversed", () => {
  expect(validateStatement(statement({ periodStart: "2026-10-01" }))).toMatchObject({
    error: "period_mismatch",
    reason: "too_long",
    days: 75,
  });
  expect(validateStatement(statement({ periodStart: "2026-12-20" }))).toMatchObject({
    error: "period_mismatch",
    reason: "order",
  });
  // 45 days exactly is allowed.
  expect(validateStatement(statement({ periodStart: "2026-10-31" })).ok).toBe(true);
});

test("rows must fall between periodStart minus 7 days and periodEnd", () => {
  const input = statement();
  input.rows[0].txnDate = "2026-11-09"; // periodStart - 7: allowed
  input.rows[1].txnDate = "2026-11-08"; // periodStart - 8
  input.rows[2].txnDate = "2026-12-16"; // after periodEnd
  expect(validateStatement(input)).toEqual({
    ok: false,
    error: "row_out_of_period",
    rows: [
      { index: 1, txnDate: "2026-11-08" },
      { index: 2, txnDate: "2026-12-16" },
    ],
  });
});

test("schema rejects impossible dates, bad months and empty statements", () => {
  expect(statementSchema.safeParse(statement({ periodEnd: "2026-02-30" })).success).toBe(false);
  expect(statementSchema.safeParse(statement({ periodEnd: "2026-13-01" })).success).toBe(false);
  expect(statementSchema.safeParse(statement({ statementMonth: "2026-13" })).success).toBe(false);
  expect(statementSchema.safeParse(statement({ rows: [] })).success).toBe(false);
  const badCategory = statement();
  (badCategory.rows[0] as { category: string }).category = "Coffee";
  expect(statementSchema.safeParse(badCategory).success).toBe(false);
});
