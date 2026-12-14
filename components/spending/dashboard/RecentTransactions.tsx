"use client";

import { ArrowRight } from "lucide-react";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Doc } from "@/convex/_generated/dataModel";
import { categoryKey, seriesColor } from "@/lib/spending/chart";
import { sourceLabel } from "@/lib/spending/format";
import { dayLabel, monthLabel } from "@/lib/spending/month";
import { CategoryChip } from "../CategoryChip";
import { Money } from "../Money";
import type { SpendingLookups } from "../useSpendingLookups";

interface RecentTransactionsProps {
  month: string;
  rows: Doc<"spendingTransactions">[] | undefined;
  lookups: SpendingLookups;
  slots: Map<string, number>;
}

/** The newest rows of the month, with a link to the full table. */
export function RecentTransactions({ month, rows, lookups, slots }: RecentTransactionsProps) {
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Recent transactions</CardTitle>
        <CardDescription>{monthLabel(month)}</CardDescription>
        <CardAction>
          <a
            href={`/dashboard/spending/transactions?month=${month}`}
            className="inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline"
          >
            See all <ArrowRight className="size-4" />
          </a>
        </CardAction>
      </CardHeader>
      <CardContent>
        {!rows ? (
          <div className="space-y-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No transactions in {monthLabel(month)}.</p>
        ) : (
          <ul className="divide-y">
            {rows.map((row) => {
              const category = row.categoryId ? lookups.categoryById.get(row.categoryId) : undefined;
              const slot = slots.get(categoryKey(row.categoryId ?? null));
              return (
                <li key={row._id} className="flex items-center gap-3 py-2.5">
                  <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">{dayLabel(row.txnDate)}</span>
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="truncate text-sm font-medium">{row.description}</p>
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <CategoryChip
                        name={category?.name ?? null}
                        color={category ? seriesColor(slot ?? null) : undefined}
                      />
                      <span className="truncate text-xs text-muted-foreground">
                        {sourceLabel(lookups.sourceById.get(row.sourceId))}
                      </span>
                    </div>
                  </div>
                  <Money
                    cents={row.amountCents}
                    className={row.excluded ? "text-sm text-muted-foreground line-through" : "text-sm font-medium"}
                  />
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
