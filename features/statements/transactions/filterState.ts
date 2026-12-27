export type Sort = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
export type SortKey = "date" | "amount";

export const NO_FILTERS = { search: "", month: "", cardId: "", statementId: "", category: "", flaggedOnly: false };
export type Filters = typeof NO_FILTERS;

/** Which rows the Transactions page asks for. */
export type FilterState = { values: Filters; sort: Sort; page: number };

export const initialFilterState: FilterState = { values: NO_FILTERS, sort: "date_desc", page: 1 };

/**
 * Changes some filters and goes back to page 1. A statement already is one card and period, so
 * picking one clears Month and Card, and picking either of those clears the statement.
 */
export function withFilters(state: FilterState, change: Partial<Filters>): FilterState {
  const values = { ...state.values, ...change };
  if (change.statementId !== undefined) Object.assign(values, { month: "", cardId: "" });
  else if (change.month !== undefined || change.cardId !== undefined) values.statementId = "";
  return { ...state, values, page: 1 };
}

export const withSort = (state: FilterState, sort: Sort): FilterState => ({ ...state, sort, page: 1 });

/** Header click: newest or largest first, then flips. */
export const withSortToggled = (state: FilterState, key: SortKey) =>
  withSort(state, state.sort === `${key}_desc` ? `${key}_asc` : `${key}_desc`);
