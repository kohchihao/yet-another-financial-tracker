"use client";

import type { RowSelectionState } from "@tanstack/react-table";
import { useQuery } from "convex/react";
import { CircleCheck } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useIsMobile } from "@/hooks/use-mobile";
import { sourceLabel } from "@/lib/spending/format";
import { monthLabel } from "@/lib/spending/month";
import { BulkActionsBar } from "../transactions/BulkActionsBar";
import { SpendingTable } from "../transactions/SpendingTable";
import { TransactionCardList } from "../transactions/TransactionCardList";
import { useSpendingLookups } from "../useSpendingLookups";

interface ReviewListProps {
  /** Only this statement's rows. */
  statementId?: Id<"statements">;
}

/**
 * Every row that needs Marcus, grouped by statement ("Citi Rewards •• 1937 ·
 * Nov 2026 · 9 to review"). Rows leave the list as they are fixed. The row
 * controls are the Transactions page's own (category with "Use for all",
 * accept, mark OK, exclude, delete), plus the same bulk bar.
 */
export function ReviewList({ statementId }: ReviewListProps) {
  const review = useQuery(api.spending.review.list, statementId ? { statementId } : {});
  const lookups = useSpendingLookups();
  const isMobile = useIsMobile();
  const [selection, setSelection] = useState<RowSelectionState>({});

  if (review === undefined || !lookups.ready) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (review.total === 0) {
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-center">
        <CircleCheck className="size-8 text-emerald-600 dark:text-emerald-400" aria-hidden />
        <p className="font-medium">Nothing to review</p>
        <p className="text-sm text-muted-foreground">New rows show here after the next import.</p>
      </div>
    );
  }

  // Selection can hold rows that left the list; only act on the ones still here.
  const visible = new Set(review.groups.flatMap((g) => g.rows.map((r) => r._id as string)));
  const selectedIds = Object.keys(selection).filter((id) => selection[id] && visible.has(id)) as Id<"spendingTransactions">[];

  return (
    <div className="space-y-6">
      {review.groups.map((group) => {
        const source = sourceLabel(lookups.sourceById.get(group.sourceId));
        const label = group.statementMonth ? `${source} · ${monthLabel(group.statementMonth)}` : `${source} · Added by hand`;
        return (
          <section key={group.statementId ?? `manual-${group.sourceId}`} aria-label={label} className="space-y-2">
            <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-medium">
              {label}
              <span className="font-normal text-muted-foreground">· {group.rows.length} to review</span>
            </h3>
            {isMobile ? (
              <TransactionCardList rows={group.rows} lookups={lookups} selection={selection} onSelectionChange={setSelection} />
            ) : (
              <SpendingTable rows={group.rows} lookups={lookups} selection={selection} onSelectionChange={setSelection} />
            )}
          </section>
        );
      })}
      {review.capped && (
        <p className="text-sm text-muted-foreground">Showing the newest {review.total}. More appear as you clear these.</p>
      )}
      <BulkActionsBar ids={selectedIds} categories={lookups.categories} onDone={() => setSelection({})} />
    </div>
  );
}
