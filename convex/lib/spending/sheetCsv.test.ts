import { describe, expect, test } from "vitest";
import { groupSheetRows, parseCsv, parseSheetCsv, sheetCategories } from "./sheetCsv";

const HEADER =
  "Statement Month,Card,Card last 4,Txn Date,Post Date,Description,Category,Foreign Currency,Foreign Amount,Amount SGD,Type";

function csv(...lines: string[]) {
  return [HEADER, ...lines].join("\n");
}

describe("parseCsv", () => {
  test("reads quotes, escaped quotes, commas, CRLF, a BOM and blank lines", () => {
    const text = '﻿a,"b, c","say ""hi"""\r\n\r\n1,2,3\n';
    expect(parseCsv(text)).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
  });
});

describe("parseSheetCsv", () => {
  test("maps the four sheet types and keeps payments and credits out of spending", () => {
    const { rows, errors, warnings } = parseSheetCsv(
      csv(
        "2026-09,Sample Card,1234,2026-08-17,,SAMPLE SHOP SG MP,Shopping,,,51.67,Purchase",
        "2026-09,Sample Card,1234,2026-08-21,,PAYMENT - THANK YOU,Payment/Credit,,,-593.62,Payment",
        "2026-09,Sample Card,1234,2026-08-22,,SAMPLE SHOP SG MP,Shopping,,,-4.90,Refund",
        "2026-09,Sample Card,1234,2026-08-23,,CCY CONVERSION FEE SGD 1.20,Fees,,,1.20,Fee",
        '2026-09,Sample Card,1234,2026-09-02,2026-09-03,SAMPLE APP,Online/Subscriptions,USD,96.00,"1,126.28",Purchase',
        "2026-09,Sample Card,1234,2026-09-04,,CASH REBATE,Payment/Credit,,,-2.00,Refund",
      ),
    );
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
    expect(rows.map((row) => [row.type, row.amountCents, row.excluded])).toEqual([
      ["purchase", 5167, false],
      ["bill_payment", -59362, true],
      ["refund", -490, false],
      ["fee", 120, false],
      ["purchase", 112628, false],
      ["refund", -200, true],
    ]);
    expect(rows[0]).toMatchObject({ line: 2, merchantKey: "SAMPLE SHOP MP", last4: "1234", postDate: undefined });
    expect(rows[3].merchantKey).toBe("CCY CONVERSION FEE");
    expect(rows[4]).toMatchObject({ postDate: "2026-09-03", foreignCurrency: "USD", foreignAmount: 96 });
  });

  test("reports bad rows by line and missing columns", () => {
    expect(parseSheetCsv("Card,Description\nA,B").errors[0].message).toContain('Missing column "Statement Month"');
    const { rows, errors } = parseSheetCsv(
      csv(
        "2026/09,Sample Card,12345,17-08-2026,,X,Shopping,US,abc,1.2.3,Gift",
        "2026-09,Sample Card,,2026-08-17,,OK ROW,Shopping,,,5.00,purchase",
      ),
    );
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].line).toBe(2);
    for (const part of ["Statement Month", "Card last 4", "Txn Date", "Foreign Currency", "Foreign Amount", "Amount SGD", "Type"]) {
      expect(errors[0].message).toContain(part);
    }
  });

  test("warns when a sign does not fit the type", () => {
    const { warnings } = parseSheetCsv(
      csv(
        "2026-09,Sample Card,,2026-08-17,,A,Shopping,,,-5.00,Purchase",
        "2026-09,Sample Card,,2026-08-17,,B,Shopping,,,5.00,Refund",
      ),
    );
    expect(warnings.map((w) => w.line)).toEqual([2, 3]);
  });
});

describe("groupSheetRows", () => {
  test("groups by card and statement month, with the period and occurrences", () => {
    const { rows } = parseSheetCsv(
      csv(
        "2026-09,Card A,1111,2026-08-20,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
        "2026-09,Card A,,2026-08-18,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
        "2026-09,Card A,1111,2026-08-20,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
        "2026-09,Card B,2222,2026-08-20,,SAMPLE COFFEE,Dining,,,5.50,Purchase",
        "2026-10,Card A,1111,2026-09-20,,SAMPLE TAXI,Transport,,,12.00,Purchase",
      ),
    );
    const groups = groupSheetRows(rows);
    expect(groups.map((g) => [g.card, g.statementMonth, g.periodStart, g.periodEnd, g.rows.length])).toEqual([
      ["Card A", "2026-09", "2026-08-18", "2026-08-20", 3],
      ["Card B", "2026-09", "2026-08-20", "2026-08-20", 1],
      ["Card A", "2026-10", "2026-09-20", "2026-09-20", 1],
    ]);
    expect(groups[0].rows.map((row) => row.occurrence)).toEqual([0, 0, 1]);
    expect(groups[1].rows[0].occurrence).toBe(0);
    expect(sheetCategories(rows)).toEqual(["Dining", "Transport"]);
  });
});
