import { describe, expect, it } from "vitest";
import { parseSheetCsv } from "@/convex/lib/spending/sheetCsv";
import { centsToAmount, exportSpendingCsv } from "./csv";
import { activeFilterCount, filtersToQueryArgs, filtersToSearch, parseFilters } from "./filters";

describe("filters in the URL", () => {
  it("reads and writes every filter", () => {
    const filters = parseFilters(new URLSearchParams("month=2026-11&card=abc&category=none&flagged=1&q=grab"));
    expect(filters).toEqual({ month: "2026-11", card: "abc", category: "none", flagged: true, q: "grab" });
    expect(filtersToSearch(filters)).toBe("month=2026-11&card=abc&category=none&flagged=1&q=grab");
    expect(activeFilterCount(filters)).toBe(5);
  });

  it("drops bad or empty values", () => {
    expect(parseFilters({ month: "2026-13", q: "  ", flagged: "yes" })).toEqual({
      month: undefined, card: undefined, category: undefined, flagged: false, q: undefined,
    });
    expect(filtersToSearch(parseFilters({}))).toBe("");
  });

  it("maps to the query arguments", () => {
    expect(filtersToQueryArgs(parseFilters({ category: "none", flagged: "1" }))).toEqual({ uncategorised: true, flaggedOnly: true });
    expect(filtersToQueryArgs(parseFilters({ category: "cat1", card: "src1", q: "x" }))).toEqual({ categoryId: "cat1", sourceId: "src1", search: "x" });
  });
});

describe("exportSpendingCsv", () => {
  it("formats cents without float maths", () => {
    expect(centsToAmount(123450)).toBe("1234.50");
    expect(centsToAmount(-5)).toBe("-0.05");
    expect(centsToAmount(0)).toBe("0.00");
  });

  it("writes the sheet layout, which the backfill parser reads back", () => {
    const csv = exportSpendingCsv([
      { statementMonth: "2026-11", sourceName: "Card A", last4: "1111", txnDate: "2026-11-03", postDate: "2026-11-05", description: 'SAMPLE "CAFE", SG', categoryName: "Food", amountCents: 1234, type: "purchase" },
      { statementMonth: "2026-11", sourceName: "Card A", last4: "1111", txnDate: "2026-11-04", description: "SAMPLE SHOP", categoryName: "Shopping", foreignCurrency: "MYR", foreignAmount: 10.5, amountCents: -300, type: "refund" },
      { statementMonth: "2026-11", sourceName: "Card A", txnDate: "2026-11-05", description: "=HYPERLINK()", categoryName: null, amountCents: 100, type: "fee" },
    ]);
    const parsed = parseSheetCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.map((r) => [r.description, r.amountCents, r.type, r.category])).toEqual([
      ['SAMPLE "CAFE", SG', 1234, "purchase", "Food"],
      ["SAMPLE SHOP", -300, "refund", "Shopping"],
      ["=HYPERLINK()", 100, "fee", ""],
    ]);
    expect(csv).toContain('"=HYPERLINK()"');
  });
});
