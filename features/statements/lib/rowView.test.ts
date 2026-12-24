import { expect, test } from "vitest";
import { formatSgd } from "./format";
import { toCsvCells, toRowView, type StatementRow } from "./rowView";

const ROW: StatementRow = {
  txnDate: "2026-12-09",
  description: "NOTION LABS",
  category: "Subscriptions",
  kind: "purchase",
  amountCents: 1308,
  foreign: { currency: "USD", amountMinor: 1000 },
  card: { label: "UOB PPV", last4: "4821" },
  flags: ["price_up", "fx_fee"],
};

test("toRowView formats a row for display", () => {
  expect(toRowView(ROW, formatSgd)).toEqual({
    date: "09 Dec",
    description: "NOTION LABS",
    foreign: "USD 10.00",
    category: "Subscriptions",
    card: "UOB PPV ··4821",
    amount: "S$13.08",
    isFee: false,
  });
  expect(toRowView({ ...ROW, foreign: undefined }, () => "S$****")).toMatchObject({ foreign: null, amount: "S$****" });
});

test("only fees and interest count as fees", () => {
  const fee = (kind: StatementRow["kind"]) => toRowView({ ...ROW, kind }, formatSgd).isFee;
  expect([fee("fee"), fee("interest")]).toEqual([true, true]);
  expect([fee("purchase"), fee("payment"), fee("refund"), fee("cashback")]).toEqual([false, false, false, false]);
});

test("toCsvCells keeps amounts plain and joins flag labels", () => {
  expect(toCsvCells(ROW)).toEqual({
    card: "UOB PPV 4821",
    amount: "13.08",
    foreign: "USD 10.00",
    flags: "Price up; FX fee",
  });
  expect(toCsvCells({ ...ROW, amountCents: -50000, foreign: undefined, flags: [] })).toMatchObject({
    amount: "-500.00",
    foreign: "",
    flags: "",
  });
});
