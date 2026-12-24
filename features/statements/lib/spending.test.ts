import { expect, test } from "vitest";
import { outgoingByCard, spendingSummary, type SpendRow } from "./spending";

function row(txnDate: string, amountCents: number, overrides: Partial<SpendRow> = {}): SpendRow {
  return { txnDate, cardId: "uob", category: "Dining", kind: "purchase", amountCents, excluded: false, ...overrides };
}

const rows: SpendRow[] = [
  // December 2026
  row("2026-12-08", 960),
  row("2026-12-12", 1840, { category: "Transport", cardId: "citi" }),
  row("2026-12-09", 1308, { category: "Fees", kind: "fee", cardId: "citi" }),
  row("2026-12-01", 250, { category: "Fees", kind: "interest" }),
  row("2026-12-04", -148000, { category: "Other", kind: "payment" }),
  row("2026-12-08", -3990, { category: "Shopping", kind: "refund" }),
  row("2026-12-15", -500, { category: "Other", kind: "cashback" }),
  row("2026-12-06", 99900, { category: "Shopping", excluded: true }),
  // November 2026 and January 2026
  row("2026-11-20", 5000),
  row("2026-01-15", 1001),
  // December 2025 is outside the 12 months ending Dec 2026
  row("2025-12-31", 100000),
];

test("spending summary for a month", () => {
  expect(spendingSummary(rows, "2026-12")).toEqual({
    month: "2026-12",
    outgoingCents: 4358,
    previousMonthCents: 5000,
    changeCents: -642,
    // (4358 + 5000 + 1001) / 3 months with outgoing = 3453
    twelveMonthAvgCents: 3453,
    byCategory: { Dining: 960, Transport: 1840, Fees: 1558 },
    byCard: { uob: 1210, citi: 3148 },
    feesCents: 1558,
  });
});

test("previous month crosses the year and empty months are zero", () => {
  const january = spendingSummary(rows, "2026-01");
  expect(january.outgoingCents).toBe(1001);
  expect(january.previousMonthCents).toBe(100000);
  expect(january.twelveMonthAvgCents).toBe(50501); // (1001 + 100000) / 2, rounded
  expect(spendingSummary([], "2026-12")).toMatchObject({
    outgoingCents: 0,
    twelveMonthAvgCents: null,
    byCategory: {},
  });
});

test("outgoingByCard sums outgoing per card for each month, empty months included", () => {
  expect(outgoingByCard(rows, ["2026-10", "2026-11", "2026-12"])).toEqual([
    { month: "2026-10", byCard: {} },
    { month: "2026-11", byCard: { uob: 5000 } },
    { month: "2026-12", byCard: { uob: 1210, citi: 3148 } },
  ]);
});
