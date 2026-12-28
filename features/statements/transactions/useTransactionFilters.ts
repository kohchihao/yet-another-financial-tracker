import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category } from "@/features/statements/lib/schema";
import {
  initialFilterState,
  NO_FILTERS,
  withFilters,
  withSort,
  withSortToggled,
  type Filters,
  type FilterState,
  type Sort,
  type SortKey,
} from "./filterState";

/** Filters, sort and page. `onChange` runs whenever the rows change. */
export function useTransactionFilters(onChange: () => void) {
  const [state, setState] = useState(initialFilterState);
  const { values, sort, page } = state;

  const update = (change: (state: FilterState) => FilterState) => {
    setState(change);
    onChange();
  };
  const filter = (change: Partial<Filters>) => update((s) => withFilters(s, change));

  return {
    page,
    goTo: (page: number) => update((s) => ({ ...s, page })),
    sort,
    setSort: (sort: Sort) => update((s) => withSort(s, sort)),
    toggleSort: (key: SortKey) => update((s) => withSortToggled(s, key)),
    /** For the queries: unset filters are left out. */
    args: {
      month: values.month || undefined,
      cardId: (values.cardId || undefined) as Id<"cards"> | undefined,
      statementId: (values.statementId || undefined) as Id<"statements"> | undefined,
      category: (values.category || undefined) as Category | undefined,
      flaggedOnly: values.flaggedOnly || undefined,
      search: values.search.trim() || undefined,
      sort,
    },
    values,
    setSearch: (search: string) => filter({ search }),
    setMonth: (month: string) => filter({ month }),
    setCard: (cardId: string) => filter({ cardId }),
    setStatement: (statementId: string) => filter({ statementId }),
    setCategory: (category: string) => filter({ category }),
    setFlaggedOnly: (flaggedOnly: boolean) => filter({ flaggedOnly }),
    clear: () => filter(NO_FILTERS),
  };
}
