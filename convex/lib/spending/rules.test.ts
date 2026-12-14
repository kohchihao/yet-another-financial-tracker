import { describe, expect, test } from "vitest";
import type { Id } from "../../_generated/dataModel";
import { matchRule, ruleMatches, type MatchableRule } from "./rules";

const card = "src_card" as Id<"fundingSources">;
const bank = "src_bank" as Id<"fundingSources">;
const food = "cat_food" as Id<"categories">;
const transport = "cat_transport" as Id<"categories">;
const shopping = "cat_shopping" as Id<"categories">;
const bills = "cat_bills" as Id<"categories">;

function rule(partial: Partial<MatchableRule> & Pick<MatchableRule, "match" | "pattern">): MatchableRule {
  return { priority: 0, categoryId: food, ...partial };
}

describe("ruleMatches", () => {
  test("exact matches the whole key only", () => {
    const r = rule({ match: "exact", pattern: "GRAB" });
    expect(ruleMatches(r, "GRAB")).toBe(true);
    expect(ruleMatches(r, "GRAB GRABFOOD")).toBe(false);
  });

  test("prefix matches whole leading words", () => {
    const r = rule({ match: "prefix", pattern: "GRAB" });
    expect(ruleMatches(r, "GRAB")).toBe(true);
    expect(ruleMatches(r, "GRAB GRABFOOD")).toBe(true);
    expect(ruleMatches(r, "GRABBER CAFE")).toBe(false);
  });

  test("contains matches whole words anywhere", () => {
    const r = rule({ match: "contains", pattern: "FAIRPRICE" });
    expect(ruleMatches(r, "NTUC FAIRPRICE TAMPINES")).toBe(true);
    expect(ruleMatches(r, "FAIRPRICEXTRA")).toBe(false);
  });

  test("multi-word patterns", () => {
    expect(ruleMatches(rule({ match: "prefix", pattern: "NTUC FAIRPRICE" }), "NTUC FAIRPRICE TAMPINES")).toBe(true);
    expect(ruleMatches(rule({ match: "contains", pattern: "THANK YOU" }), "PAYMENT THANK YOU")).toBe(true);
  });

  test("an empty pattern matches nothing", () => {
    expect(ruleMatches(rule({ match: "contains", pattern: " " }), "ANY")).toBe(false);
  });
});

describe("matchRule", () => {
  const row = { merchantKey: "GRAB GRABFOOD", sourceId: card };

  test("returns null when nothing matches", () => {
    expect(matchRule([rule({ match: "exact", pattern: "GOJEK" })], row)).toBeNull();
  });

  test("higher priority wins over a longer pattern", () => {
    const low = rule({ match: "exact", pattern: "GRAB GRABFOOD", categoryId: food, priority: 0 });
    const high = rule({ match: "prefix", pattern: "GRAB", categoryId: transport, priority: 10 });
    expect(matchRule([low, high], row)).toBe(high);
  });

  test("same priority: the longest pattern wins", () => {
    const broad = rule({ match: "prefix", pattern: "GRAB", categoryId: transport });
    const narrow = rule({ match: "prefix", pattern: "GRAB GRABFOOD", categoryId: food });
    expect(matchRule([broad, narrow], row)).toBe(narrow);
    expect(matchRule([narrow, broad], row)).toBe(narrow);
  });

  test("same priority and length: exact beats prefix beats contains", () => {
    const contains = rule({ match: "contains", pattern: "GRAB GRABFOOD", categoryId: shopping });
    const prefix = rule({ match: "prefix", pattern: "GRAB GRABFOOD", categoryId: transport });
    const exact = rule({ match: "exact", pattern: "GRAB GRABFOOD", categoryId: food });
    expect(matchRule([contains, prefix, exact], row)).toBe(exact);
    expect(matchRule([contains, prefix], row)).toBe(prefix);
  });

  test("a rule limited to another source is skipped", () => {
    const bankOnly = rule({ match: "prefix", pattern: "GRAB", sourceId: bank, categoryId: bills });
    expect(matchRule([bankOnly], row)).toBeNull();
  });

  test("a rule limited to this source beats a global one", () => {
    const global = rule({ match: "prefix", pattern: "GRAB", categoryId: transport });
    const scoped = rule({ match: "prefix", pattern: "GRAB", sourceId: card, categoryId: food });
    expect(matchRule([global, scoped], row)).toBe(scoped);
  });

  test("a suggested rule never matches until approved", () => {
    const suggested = rule({ match: "prefix", pattern: "GRAB", status: "suggested", priority: 99 });
    const active = rule({ match: "prefix", pattern: "GRAB", status: "active", categoryId: transport });
    expect(matchRule([suggested], row)).toBeNull();
    expect(matchRule([suggested, active], row)).toBe(active);
  });

  test("keeps setType and setExcluded on the match", () => {
    const billPay = rule({
      match: "exact",
      pattern: "PAYMENT THANK YOU",
      categoryId: bills,
      setType: "bill_payment",
      setExcluded: true,
    });
    expect(
      matchRule([billPay], { merchantKey: "PAYMENT THANK YOU", sourceId: card }),
    ).toMatchObject({ setType: "bill_payment", setExcluded: true });
  });
});
