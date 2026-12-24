import { expect, test } from "vitest";
import { deriveMetrics, formatPct, formatUnits, formatUSD } from "./calculations";

test("values a position against its cost, with and without fees", () => {
  const metrics = deriveMetrics(
    { totalUnits: 10, totalInvestedCapital: 6000, totalCapitalOutput: 6010, totalTransactionCost: 10 },
    700,
  );
  expect(metrics).toEqual({
    marketValue: 7000,
    capitalGainLoss: 990,
    capitalGainLossPct: 990 / 6010,
    roic: 1000,
    roicPct: 1000 / 6000,
    returnOnTotalCapital: 990,
    returnOnTotalCapitalPct: 990 / 6010,
    avgCostPerUnit: 600,
    avgCostPerUnitWithFees: 601,
  });
});

test("an empty position has no ratios or averages, not NaN", () => {
  const metrics = deriveMetrics(
    { totalUnits: 0, totalInvestedCapital: 0, totalCapitalOutput: 0, totalTransactionCost: 0 },
    700,
  );
  expect(Object.values(metrics).every((value) => value === 0)).toBe(true);
});

test("formats USD, percentages and units", () => {
  expect(formatUSD(1234.5)).toBe("$1,234.50");
  expect(formatUSD(-1234.567)).toBe("-$1,234.57");
  expect(formatPct(0.12345)).toBe("+12.35%");
  expect(formatPct(-0.05)).toBe("-5.00%");
  expect(formatPct(0)).toBe("+0.00%");
  expect(formatUnits(15.12345)).toBe("15.1235");
});
