"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Money } from "../Money";

interface TransactionsSummaryProps {
  summary:
    | { rowCount: number; spendCents: number; moneyInCents: number; reviewCount: number; capped: boolean }
    | undefined;
}

/** Four cards for the whole filtered set, not just the loaded page. */
export function TransactionsSummary({ summary }: TransactionsSummaryProps) {
  if (!summary) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[74px] rounded-xl" />
        ))}
      </div>
    );
  }
  const more = summary.capped ? "+" : "";
  const cards: { label: string; value: React.ReactNode }[] = [
    { label: "Rows", value: `${summary.rowCount}${more}` },
    { label: "Spent", value: <Money cents={summary.spendCents} variant="plain" /> },
    { label: "Refunds and credits", value: <Money cents={-summary.moneyInCents} /> },
    { label: "To review", value: `${summary.reviewCount}${more}` },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cards.map((card) => (
        <Card key={card.label} size="sm" className="min-w-0">
          <CardContent className="space-y-1">
            <p className="text-xs text-muted-foreground">{card.label}</p>
            <p className="truncate text-lg font-semibold tabular-nums">{card.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
