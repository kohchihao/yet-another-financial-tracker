import { describe, expect, test } from "vitest";
import type { Id } from "../../_generated/dataModel";
import { isFxFee, isPriceChange } from "./flags";
import { checkTotals, defaultMethod, inferType, maskCardNumbers } from "./importStatement";

const card = "card" as Id<"fundingSources">;

describe("checkTotals", () => {
  const sums = { debitsCents: 12345, creditsCents: 5000 };

  test("passes when sums and balances agree", () => {
    expect(checkTotals(sums, { ...sums, openingCents: 10000, closingCents: 17345 }, "credit_card")).toBeNull();
    expect(checkTotals(sums, { ...sums, openingCents: 10000, closingCents: 2655 }, "bank_account")).toBeNull();
  });

  test("reports the side and both amounts on a miss", () => {
    expect(checkTotals(sums, { debitsCents: 12346, creditsCents: 5000 }, "credit_card")).toEqual({
      side: "debits",
      expectedCents: 12346,
      gotCents: 12345,
    });
    expect(checkTotals(sums, { debitsCents: 12345, creditsCents: 4999 }, "credit_card")?.side).toBe("credits");
    expect(checkTotals(sums, { ...sums, openingCents: 0, closingCents: 1 }, "credit_card")).toEqual({
      side: "balance",
      expectedCents: 1,
      gotCents: 7345,
    });
  });

  test("skips the balance check when one balance is missing", () => {
    expect(checkTotals(sums, { ...sums, openingCents: 1 }, "credit_card")).toBeNull();
  });
});

describe("inferType", () => {
  test.each([
    ["PAYMENT - THANK YOU", -50000, "credit_card", "bill_payment"],
    ["SAMPLE STORE REFUND", -1200, "credit_card", "refund"],
    ["CASHBACK", -500, "credit_card", "cashback"],
    ["FOREIGN TXN FEE", 120, "credit_card", "fee"],
    ["INTEREST CHARGED", 300, "credit_card", "interest"],
    ["SAMPLE CAFE", 450, "credit_card", "purchase"],
    ["PAYMENT - THANK YOU", -50000, "bank_account", "income"], // money in on a bank account is income (part 12)
  ] as const)("%s (%i on %s) → %s", (description, cents, kind, type) => {
    expect(inferType(description, cents, kind)).toBe(type);
  });

  test("default method follows the source kind", () => {
    expect(defaultMethod("credit_card")).toBe("card");
    expect(defaultMethod("cash")).toBe("cash");
    expect(defaultMethod("bank_account")).toBe("other");
  });
});

describe("maskCardNumbers", () => {
  test("keeps only the last 4 digits of a card number", () => {
    expect(maskCardNumbers("REF 4111 1111 1111 1234 SAMPLE")).toBe("REF ••1234 SAMPLE");
    expect(maskCardNumbers("CARD 4111-1111-1111-9876")).toBe("CARD ••9876");
  });

  test("leaves short numbers alone", () => {
    expect(maskCardNumbers("SAMPLE 866-579-7172 NL")).toBe("SAMPLE 866-579-7172 NL");
    expect(maskCardNumbers("ORDER 12345678")).toBe("ORDER 12345678");
  });
});

describe("flag helpers", () => {
  test("price change needs a repeated amount that differs", () => {
    expect(isPriceChange(1599, [1299, 1299])).toBe(true);
    expect(isPriceChange(1299, [1299, 1299])).toBe(false);
    expect(isPriceChange(1599, [1299, 1399])).toBe(false);
    expect(isPriceChange(1599, [])).toBe(false);
  });

  test("fx fee by text or by a foreign row the same day", () => {
    const fee = { sourceId: card, txnDate: "2026-12-06", merchantKey: "FEE", amountCents: 120, type: "fee" as const, excluded: false };
    const none = { foreignDates: new Set<string>() };
    expect(isFxFee({ ...fee, description: "FOREIGN TXN FEE" }, none)).toBe(true);
    expect(isFxFee({ ...fee, description: "CCY CONVERSION FEE" }, none)).toBe(true);
    expect(isFxFee({ ...fee, description: "ANNUAL FEE" }, none)).toBe(false);
    expect(isFxFee({ ...fee, description: "ADMIN FEE" }, { foreignDates: new Set(["2026-12-06|card"]) })).toBe(true);
    expect(isFxFee({ ...fee, type: "purchase", description: "FOREIGN TXN FEE" }, none)).toBe(false);
  });
});
