import { describe, expect, test } from "vitest";
import { rowTags } from "./format";

describe("rowTags", () => {
  test("card purchases get none", () => {
    expect(rowTags({ method: "card", type: "purchase" })).toEqual([]);
    expect(rowTags({ method: "other", type: "purchase" })).toEqual([]);
  });
  test("bank methods", () => {
    expect(rowTags({ method: "paynow", type: "purchase" })).toEqual(["PayNow"]);
    expect(rowTags({ method: "giro", type: "purchase" })).toEqual(["GIRO"]);
    expect(rowTags({ method: "transfer", type: "purchase" })).toEqual(["Transfer"]);
  });
  test("non-spending types win over the method", () => {
    expect(rowTags({ method: "other", type: "bill_payment" })).toEqual(["Bill payment"]);
    expect(rowTags({ method: "transfer", type: "own_transfer" })).toEqual(["Own transfer"]);
    expect(rowTags({ method: "other", type: "income" })).toEqual(["Income"]);
  });
});
