import { expect, test } from "vitest";
import { parseCents } from "./money";
import { statementRowSchema } from "./schema";

test("parses amounts to integer cents", () => {
  expect(parseCents("1,642.35")).toBe(164235);
  expect(parseCents("1642.35")).toBe(164235);
  expect(parseCents("12")).toBe(1200);
  expect(parseCents("12.4")).toBe(1240);
  expect(parseCents("0.07")).toBe(7);
  expect(parseCents("1,234,567.89")).toBe(123456789);
});

test("parses negative amounts", () => {
  expect(parseCents("-12.40")).toBe(-1240);
  expect(parseCents("-1,480.00")).toBe(-148000);
  expect(parseCents("-0.00")).toBe(0);
});

test("never rounds: more than two decimals is rejected", () => {
  expect(parseCents("12.405")).toBeNull();
  expect(parseCents("0.001")).toBeNull();
  expect(parseCents("1,642.350")).toBeNull();
});

test("rejects empty, garbage and unsupported notations", () => {
  for (const bad of [
    "",
    " ",
    "abc",
    "12.",
    ".5",
    "S$12.40",
    "12.40 CR",
    "(12.40)",
    "+12.40",
    "−12.40",
    "1,64,2.35",
    "1642,35",
    "12 40",
    "1e3",
    "99999999999999999999",
  ]) {
    expect(parseCents(bad), bad).toBeNull();
  }
});

test("a number is not accepted as an amount", () => {
  const row = {
    txnDate: "2026-12-01",
    description: "GRAB* RIDES SINGAPORE",
    amount: 12.4,
    kind: "purchase",
    category: "Transport",
  };
  expect(statementRowSchema.safeParse(row).success).toBe(false);
  expect(statementRowSchema.safeParse({ ...row, amount: "12.40" }).success).toBe(true);
});
