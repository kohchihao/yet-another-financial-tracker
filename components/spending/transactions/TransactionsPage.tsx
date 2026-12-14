"use client";

import type { RowSelectionState } from "@tanstack/react-table";
import { usePaginatedQuery, useQuery } from "convex/react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Toaster } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { filtersToQueryArgs, filtersToSearch, type TransactionFilterState } from "@/lib/spending/filters";
import { useSpendingLookups } from "../useSpendingLookups";
import { BulkActionsBar } from "./BulkActionsBar";
import { SpendingTable } from "./SpendingTable";
import { TransactionCardList } from "./TransactionCardList";
import { TransactionFilters } from "./TransactionFilters";
import { TransactionsHeader } from "./TransactionsHeader";
import { TransactionsSummary } from "./TransactionsSummary";

const PAGE_SIZE = 50;

interface TransactionsPageProps {
  filters: TransactionFilterState;
  /** Header actions added by later parts (Add expense). */
  actions?: React.ReactNode;
}

/** /dashboard/spending/transactions: every row, filtered by the URL. */
export function TransactionsPage({ filters, actions }: TransactionsPageProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isMobile = useIsMobile();
  const lookups = useSpendingLookups();
  const [selection, setSelection] = useState<RowSelectionState>({});

  // Ids from the URL are checked by Convex; a stale one just matches nothing.
  const args = useMemo(
    () => filtersToQueryArgs(filters) as { sourceId?: Id<"fundingSources">; categoryId?: Id<"categories"> },
    [filters],
  );
  const summary = useQuery(api.spending.transactions.filteredSummary, args);
  const { results, status, loadMore } = usePaginatedQuery(api.spending.transactions.list, args, {
    initialNumItems: PAGE_SIZE,
  });

  const setFilters = useCallback(
    (next: TransactionFilterState) => {
      setSelection({});
      const search = filtersToSearch(next);
      router.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
    },
    [router, pathname],
  );

  const selectedIds = Object.keys(selection).filter((id) => selection[id]) as Id<"spendingTransactions">[];
  const loading = status === "LoadingFirstPage" || !lookups.ready;

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 lg:p-6">
      <Toaster />
      <TransactionsHeader filters={filters} lookups={lookups}>
        {actions}
      </TransactionsHeader>
      <TransactionsSummary summary={summary} />
      <TransactionFilters filters={filters} onChange={setFilters} lookups={lookups} />
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : results.length === 0 ? (
        <p className="rounded-xl border border-dashed py-12 text-center text-sm text-muted-foreground">
          No transactions match these filters.
        </p>
      ) : isMobile ? (
        <TransactionCardList rows={results} lookups={lookups} selection={selection} onSelectionChange={setSelection} />
      ) : (
        <SpendingTable rows={results} lookups={lookups} selection={selection} onSelectionChange={setSelection} />
      )}
      {!loading && results.length > 0 && (
        <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
          <span>
            Showing {results.length}
            {summary ? ` of ${summary.rowCount}${summary.capped ? "+" : ""}` : ""}
          </span>
          {status === "CanLoadMore" && (
            <Button variant="outline" onClick={() => loadMore(PAGE_SIZE)}>
              Load more
            </Button>
          )}
          {status === "LoadingMore" && <span>Loading…</span>}
        </div>
      )}
      <BulkActionsBar ids={selectedIds} categories={lookups.categories} onDone={() => setSelection({})} />
    </div>
  );
}
