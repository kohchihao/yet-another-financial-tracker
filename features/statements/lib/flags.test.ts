import { expect, test } from "vitest";
import { deriveFlags, merchantKey, type FlagRow } from "./flags";

test("merchantKey normalises descriptions", () => {
  expect(merchantKey("GRAB* RIDES SINGAPORE")).toBe("GRAB RIDES SINGAPORE");
  expect(merchantKey("Toast Box · Raffles Place")).toBe("TOAST BOX");
  expect(merchantKey("AGODA.COM · USD 312.00")).toBe("AGODA.COM");
  expect(merchantKey("SPOTIFY P0B1C2")).toBe("SPOTIFY");
  expect(merchantKey("  netflix.com  ")).toBe("NETFLIX.COM");
  expect(merchantKey("7-ELEVEN 12345")).toBe("7 ELEVEN");
});

function row(overrides: Partial<FlagRow>): FlagRow {
  const description = overrides.description ?? "KOPITIAM · TANJONG PAGAR";
  return {
    cardId: "uob",
    txnDate: "2026-12-05",
    description,
    merchantKey: merchantKey(description),
    amountCents: 720,
    kind: "purchase",
    category: "Dining",
    ...overrides,
  };
}

const history = [
  row({ txnDate: "2026-10-10", description: "NETFLIX.COM", amountCents: 2298, category: "Subscriptions" }),
  row({ txnDate: "2026-11-10", description: "NETFLIX.COM", amountCents: 2398, category: "Subscriptions" }),
  row({ txnDate: "2026-11-05", description: "GRAB* RIDES SINGAPORE", amountCents: 2210, category: "Transport" }),
  row({ txnDate: "2026-11-02" }),
];

test("price up: a subscription above its last earlier charge", () => {
  const flags = deriveFlags(
    [
      row({ txnDate: "2026-12-10", description: "NETFLIX.COM", amountCents: 2598, category: "Subscriptions" }),
      // Not a subscription, so a higher fare is not a price rise.
      row({ txnDate: "2026-12-12", description: "GRAB* RIDES SINGAPORE", amountCents: 3000, category: "Transport" }),
    ],
    history,
  );
  expect(flags).toEqual([["price_up"], []]);
  // Same as the last charge (23.98, not the older 22.98): no flag.
  expect(
    deriveFlags(
      [row({ txnDate: "2026-12-10", description: "NETFLIX.COM", amountCents: 2398, category: "Subscriptions" })],
      history,
    ),
  ).toEqual([[]]);
});

test("possible duplicate: second identical charge on the same card and day", () => {
  const grab = row({
    txnDate: "2026-12-12",
    description: "GRAB* RIDES SINGAPORE",
    amountCents: 1840,
    category: "Transport",
  });
  const flags = deriveFlags([grab, { ...grab }, { ...grab, cardId: "citi" }, { ...grab, amountCents: 1841 }], history);
  expect(flags).toEqual([[], ["possible_duplicate"], [], []]);
});

test("new merchant and FX fee", () => {
  const flags = deriveFlags(
    [
      row({ description: "KAIZEN STUDIOS PTE LTD", amountCents: 14800, category: "Shopping" }),
      row({ description: "KOPITIAM · CITY HALL" }),
      row({ description: "FOREIGN TXN FEE", kind: "fee", amountCents: 1308, category: "Fees" }),
      row({ description: "LATE PAYMENT FEE", kind: "fee", amountCents: 10000, category: "Fees" }),
      row({ description: "UNIQLO ION · REFUND", kind: "refund", amountCents: -3990, category: "Shopping" }),
    ],
    history,
  );
  expect(flags).toEqual([["new_merchant"], [], ["fx_fee"], [], []]);
});
