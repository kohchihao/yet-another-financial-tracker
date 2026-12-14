"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { categoryKey, seriesColor } from "@/lib/spending/chart";
import { monthLabel } from "@/lib/spending/month";
import { Money } from "../Money";

interface CategoryBreakdownProps {
  month: string;
  rows: { categoryId: string | null; cents: number; count: number }[] | undefined;
  categoryNames: Map<string, string>;
  /** Category key → chart slot, so a category has the same color as in the chart. */
  slots: Map<string, number>;
}

/** Totals per category for the month, as labelled bars. Doubles as the chart's table view. */
export function CategoryBreakdown({ month, rows, categoryNames, slots }: CategoryBreakdownProps) {
  const max = Math.max(1, ...(rows ?? []).map((row) => row.cents));
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Categories</CardTitle>
        <CardDescription>{monthLabel(month)}</CardDescription>
      </CardHeader>
      <CardContent>
        {!rows ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No spending in {monthLabel(month)}.</p>
        ) : (
          <ul className="space-y-3">
            {rows.map((row) => {
              const key = categoryKey(row.categoryId);
              const name = row.categoryId ? (categoryNames.get(row.categoryId) ?? "Unknown") : "Uncategorised";
              const slot = slots.get(key);
              const width = row.cents > 0 ? Math.max(2, (row.cents / max) * 100) : 0;
              return (
                <li key={key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="truncate">{name}</span>
                    <span className="shrink-0 text-muted-foreground">
                      <span className="mr-2 text-xs">{row.count}×</span>
                      <Money cents={row.cents} className="text-foreground" />
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-muted">
                    <div
                      className="h-2 rounded-full"
                      style={{ width: `${width}%`, background: seriesColor(slot ?? null) }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
