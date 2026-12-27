import { expect, test } from "vitest";
import { initialFilterState, NO_FILTERS, withFilters, withSort, withSortToggled } from "./filterState";

const onPage3 = { ...initialFilterState, page: 3 };

test("a statement and Month/Card replace each other, and other filters stay", () => {
  const byMonth = withFilters(onPage3, { month: "2026-12", cardId: "c1", category: "Dining" });
  expect(byMonth).toMatchObject({ page: 1, values: { month: "2026-12", cardId: "c1", category: "Dining" } });
  const byStatement = withFilters(byMonth, { statementId: "s1" });
  expect(byStatement.values).toEqual({ ...NO_FILTERS, statementId: "s1", category: "Dining" });
  expect(withFilters(byStatement, { search: "grab" }).values.statementId).toBe("s1");
  expect(withFilters(byStatement, { cardId: "c1" }).values).toMatchObject({ statementId: "", cardId: "c1" });
  expect(withFilters(byStatement, NO_FILTERS).values).toEqual(NO_FILTERS);
});

test("a header click sorts largest first, then flips, from page 1", () => {
  const once = withSortToggled(onPage3, "amount");
  expect(once).toMatchObject({ sort: "amount_desc", page: 1 });
  expect(withSortToggled(once, "amount").sort).toBe("amount_asc");
  expect(withSort(onPage3, "date_asc")).toMatchObject({ sort: "date_asc", page: 1 });
});
