import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import type { Category } from "@/features/statements/lib/schema";

export type Sort = "date_desc" | "date_asc" | "amount_desc" | "amount_asc";
export type SortKey = "date" | "amount";

const NO_FILTERS = { search: "", month: "", cardId: "", statementId: "", category: "", flaggedOnly: false };
type Filters = typeof NO_FILTERS;

/** Filters, sort and page. A new filter or sort goes back to page 1; `onChange` runs whenever the rows change. */
export function useTransactionFilters(onChange: () => void) {
  const [values, setValues] = useState(NO_FILTERS);
  const [sort, setSort] = useState<Sort>("date_desc");
  const [page, setPage] = useState(1);

  const goTo = (p: number) => {
    setPage(p);
    onChange();
  };
  const filter = (patch: Partial<Filters>) => {
    setValues((f) => ({ ...f, ...patch }));
    goTo(1);
  };
  const sortBy = (value: Sort) => {
    setSort(value);
    goTo(1);
  };

  return {
    page,
    goTo,
    sort,
    setSort: sortBy,
    /** Header click: newest/largest first, then flips. */
    toggleSort: (key: SortKey) => sortBy(sort === `${key}_desc` ? `${key}_asc` : `${key}_desc`),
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
    // A statement already is one card and period, so it and Month/Card replace each other.
    setMonth: (month: string) => filter({ month, statementId: "" }),
    setCard: (cardId: string) => filter({ cardId, statementId: "" }),
    setStatement: (statementId: string) => filter({ statementId, month: "", cardId: "" }),
    setCategory: (category: string) => filter({ category }),
    setFlaggedOnly: (flaggedOnly: boolean) => filter({ flaggedOnly }),
    clear: () => filter(NO_FILTERS),
  };
}
