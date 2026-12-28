import { expect, test } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { formatSgd } from "@/features/statements/lib/format";
import { exportFilename, filterOptions, plural, statementView, transactionsCsv } from "./transactionsView";

const card = { id: "card1" as Id<"cards">, label: "UOB PPV", last4: "4821" };
const statement = { id: "st1" as Id<"statements">, cardId: card.id, month: "2026-12" };
const data = { cards: [card], statements: [statement], months: ["2026-12"] };

test("filter options start with All and name the card and month", () => {
  const options = filterOptions(data);
  expect(options.monthOptions).toEqual([
    { value: "", label: "All months" },
    { value: "2026-12", label: "Dec 2026" },
  ]);
  expect(options.cardOptions[1]).toEqual({ value: "card1", label: "UOB PPV ··4821" });
  expect(options.statementOptions[1]).toEqual({ value: "st1", label: "Dec 2026 · UOB PPV ··4821" });
  expect(options.categoryOptions[0]).toEqual({ value: "", label: "All categories" });
});

test("the export is named after the statement, else the month", () => {
  expect(exportFilename(data, {})).toBe("transactions.csv");
  expect(exportFilename(data, { month: "2026-11" })).toBe("transactions-2026-11.csv");
  expect(exportFilename(data, { statementId: "st1" })).toBe("transactions-statement-4821-2026-12.csv");
});

test("a statement is compared with its printed total only when it came from a PDF", () => {
  const details = {
    sourceKind: "pdf" as const,
    filename: "dec.pdf",
    periodStart: "2026-11-16",
    periodEnd: "2026-12-15",
    printedTotalCents: 10000,
    importedTotalCents: 9900,
    chargesCents: 59900,
    rowCount: 3,
  };
  expect(statementView(details, formatSgd)).toEqual({
    file: "dec.pdf",
    period: "16 Nov – 15 Dec 2026",
    rows: "3",
    charges: "S$599.00",
    credits: "−S$500.00",
    printedTotal: "S$100.00",
    matches: false,
    difference: "−S$1.00",
  });
  expect(statementView({ ...details, sourceKind: "sheet", filename: null }, formatSgd)).toMatchObject({
    file: "No file name saved",
    printedTotal: null,
  });
});

test("the CSV has one line per row, with excluded rows marked", () => {
  const row = {
    txnDate: "2026-12-09",
    postDate: undefined,
    description: "GRAB, SINGAPORE",
    merchantKey: "GRAB",
    category: "Transport" as const,
    kind: "purchase" as const,
    amountCents: 1840,
    foreign: undefined,
    card,
    flags: [],
    excluded: true,
  };
  expect(transactionsCsv([row]).split("\r\n")).toEqual([
    "Txn date,Post date,Description,Category,Type,Card,Amount SGD,Foreign,Flags,Excluded",
    '2026-12-09,,"GRAB, SINGAPORE",Transport,Purchase,UOB PPV 4821,18.40,,,yes',
    "",
  ]);
});

test("plural", () => {
  expect([plural(1, "row"), plural(0, "row"), plural(2, "card")]).toEqual(["1 row", "0 rows", "2 cards"]);
});
