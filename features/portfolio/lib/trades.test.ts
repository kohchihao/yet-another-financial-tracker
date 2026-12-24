import { expect, test } from "vitest";
import { computeTotalUnits } from "./trades";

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
