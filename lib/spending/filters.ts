import { isIsoMonth } from "@/convex/lib/spending/dates";

/**
 * Transactions page filters, kept in the URL:
 *   ?month=2026-11&card=<sourceId>&category=<categoryId|none>&flagged=1&q=grab
 * Ids are passed through as strings; Convex checks them.
 */
export interface TransactionFilterState {
  month?: string;
  card?: string;
  /** A category id, or "none" for rows with no category. */
  category?: string;
  flagged: boolean;
  q?: string;
}

type Params = { [key: string]: string | string[] | undefined } | URLSearchParams;

function read(params: Params, key: string): string | undefined {
  const value = params instanceof URLSearchParams ? params.get(key) ?? undefined : params[key];
  const text = Array.isArray(value) ? value[0] : value;
  return text === undefined || text.trim() === "" ? undefined : text.trim();
}

export function parseFilters(params: Params): TransactionFilterState {
  const month = read(params, "month");
  return {
    month: month && isIsoMonth(month) ? month : undefined,
    card: read(params, "card"),
    category: read(params, "category"),
    flagged: read(params, "flagged") === "1",
    q: read(params, "q")?.slice(0, 100),
  };
}

/** The query string for a filter state, without the leading "?". Empty filters are left out. */
export function filtersToSearch(filters: TransactionFilterState): string {
  const params = new URLSearchParams();
  if (filters.month) params.set("month", filters.month);
  if (filters.card) params.set("card", filters.card);
  if (filters.category) params.set("category", filters.category);
  if (filters.flagged) params.set("flagged", "1");
  if (filters.q) params.set("q", filters.q);
  return params.toString();
}

/** The arguments for transactions.list, filteredSummary and exportRows. */
export function filtersToQueryArgs(filters: TransactionFilterState) {
  return {
    ...(filters.month ? { month: filters.month } : {}),
    ...(filters.card ? { sourceId: filters.card } : {}),
    ...(filters.category === "none"
      ? { uncategorised: true }
      : filters.category
        ? { categoryId: filters.category }
        : {}),
    ...(filters.flagged ? { flaggedOnly: true } : {}),
    ...(filters.q ? { search: filters.q } : {}),
  };
}

export function activeFilterCount(filters: TransactionFilterState): number {
  return [filters.month, filters.card, filters.category, filters.flagged || undefined, filters.q].filter(Boolean).length;
}
