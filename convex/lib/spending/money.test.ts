import { describe, expect, test } from "vitest";
import { formatSgd, isValidAmount, sumCents, toCents } from "./money";

describe("toCents", () => {
  test.each([
    ["0", 0],
    ["0.00", 0],
    ["7", 700],
    ["7.5", 750],
    ["7.05", 705],
    ["12.30", 1230],
    ["1,234.50", 123450],
    ["12,345,678.90", 1234567890],
    ["1234.56", 123456],
    ["-12.30", -1230],
    ["+12.30", 1230],
    ["S$1,234.50", 123450],
    ["$9.99", 999],
    ["-S$5.00", -500],
    ["  42.10  ", 4210],
    // Values that break float maths: 0.1 + 0.2, 1.005 * 100.
    ["0.10", 10],
    ["0.29", 29],
    ["1.15", 115],
    ["4.35", 435],
  ])("%s → %i", (input, expected) => {
    expect(toCents(input)).toBe(expected);
  });

  test.each([
    "",
    "abc",
    "12.345",
    "1,23.00",
    "12,34",
    "1.2.3",
    "--5",
    "12 CR",
    "1e3",
    ".50",
  ])("rejects %j", (input) => {
    expect(() => toCents(input)).toThrow(/Invalid amount/);
    expect(isValidAmount(input)).toBe(false);
  });
});

describe("formatSgd", () => {
  test.each([
    [0, "S$0.00"],
    [5, "S$0.05"],
    [123450, "S$1,234.50"],
    [1234567890, "S$12,345,678.90"],
    [-1230, "-S$12.30"],
  ])("%i → %s", (cents, expected) => {
    expect(formatSgd(cents)).toBe(expected);
  });

  test("signDisplay never drops the minus", () => {
    expect(formatSgd(-1230, { signDisplay: "never" })).toBe("S$12.30");
  });

  test("round-trips with toCents", () => {
    for (const cents of [0, 1, 99, 100, 101, 123456, -98765]) {
      expect(toCents(formatSgd(cents))).toBe(cents);
    }
  });

  test("rejects fractional cents", () => {
    expect(() => formatSgd(12.5)).toThrow();
  });
});

describe("sumCents", () => {
  test("adds integers exactly", () => {
    expect(sumCents([10, 20, -5])).toBe(25);
  });

  test("rejects a non-integer", () => {
    expect(() => sumCents([10, 0.5])).toThrow();
  });
});
