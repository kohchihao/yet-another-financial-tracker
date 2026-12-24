import { expect, test } from "vitest";
import { computeTotalUnits, exceedsHoldings, roundUnits } from "./trades";

test("units held are buys minus sells", () => {
  const trade = { date: "2026-01-15", priceUSD: 600, createdAt: 0 };
  expect(computeTotalUnits([])).toBe(0);
  expect(
    computeTotalUnits([
      { ...trade, type: "BUY", units: 10 },
      { ...trade, type: "SELL", units: 2.5 },
      { ...trade, type: "BUY", units: 1 },
    ]),
  ).toBe(8.5);
});

test("a sell may not exceed the units held, apart from rounding drift", () => {
  expect(exceedsHoldings(10, 10)).toBe(false);
  expect(exceedsHoldings(0.3, 0.1 + 0.2)).toBe(false);
  expect(exceedsHoldings(10.000009, 10)).toBe(false);
  expect(exceedsHoldings(10.0001, 10)).toBe(true);
});

test("units are rounded to 4 decimals", () => {
  expect(roundUnits(1.23456)).toBe(1.2346);
  expect(roundUnits(2)).toBe(2);
});
