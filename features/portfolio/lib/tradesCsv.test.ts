import { expect, test } from "vitest";
import { exportToCsv, generateTemplate, parseCsv } from "./tradesCsv";

const HEADER =
  "Date,Type,Price (USD),Units,Transaction Cost (USD),Invested Capital (USD),Total Capital Output (USD)";

test("exports trades with \\n line ends and no trailing newline", () => {
  const trade = {
    date: "2026-01-15",
    type: "BUY" as const,
    priceUSD: 600.25,
    units: 10.1235,
    transactionCostUSD: 1.7,
    investedCapitalUSD: 6076.63,
    totalCapitalOutputUSD: 6078.33,
  };
  expect(exportToCsv([trade])).toBe(`${HEADER}\n2026-01-15,BUY,600.25,10.1235,1.7,6076.63,6078.33`);
  expect(exportToCsv([])).toBe(HEADER);
  expect(generateTemplate()).toBe(`${HEADER}\n`);
});

test("reads back an export, ignoring the derived columns, blank lines and CRLF", () => {
  const { valid, errors } = parseCsv(`${HEADER}\r\n2026-01-15,BUY,600.25,10.5,0,0,0\r\n\r\n`);
  expect(errors).toEqual([]);
  expect(valid).toEqual([
    { type: "BUY", date: "2026-01-15", priceUSD: 600.25, units: 10.5, transactionCostUSD: 0 },
  ]);
});

test("rejects an empty file and wrong headers", () => {
  expect(parseCsv("  \n")).toEqual({ valid: [], errors: [{ row: 0, reason: "File is empty" }] });
  expect(parseCsv("Date,Type\n")).toEqual({
    valid: [],
    errors: [{ row: 1, reason: `Invalid headers. Expected: "${HEADER}"` }],
  });
});

test("reports each bad row by its line number and keeps the good ones", () => {
  const { valid, errors } = parseCsv(
    [
      HEADER,
      "2026-05-01,BUY,660,1,1,0,0",
      "01/05/2026,BUY,660,1,1,0,0",
      "2026-05-01,HOLD,660,1,1,0,0",
      "2026-05-01,BUY,-1,1,1,0,0",
      "2026-05-01,BUY,660,0,1,0,0",
      "2026-05-01,BUY,660,1,x,0,0",
      "2026-05-01,BUY",
    ].join("\n"),
  );
  expect(valid).toHaveLength(1);
  expect(errors).toEqual([
    { row: 3, reason: 'Invalid date "01/05/2026", expected YYYY-MM-DD' },
    { row: 4, reason: 'Invalid type "HOLD", must be BUY or SELL' },
    { row: 5, reason: 'Invalid price "-1"' },
    { row: 6, reason: 'Invalid units "0"' },
    { row: 7, reason: 'Invalid transaction cost "x"' },
    { row: 8, reason: "Expected 7 columns, got 2" },
  ]);
});
