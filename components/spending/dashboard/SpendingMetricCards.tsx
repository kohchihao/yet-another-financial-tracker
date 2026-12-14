"use client";

import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { usePrivacy } from "@/context/PrivacyContext";
import type { Id } from "@/convex/_generated/dataModel";
import { formatChangeRatio } from "@/lib/spending/format";
import { monthLabel } from "@/lib/spending/month";
import { cn } from "@/lib/utils";
import { Money } from "../Money";

export interface MonthSummary {
  month: string;
  spendCents: number;
  previousSpendCents: number;
  changeCents: number;
  changeRatio: number | null;
  rowCount: number;
  topCategory: { categoryId: Id<"categories"> | null; cents: number; count: number } | null;
  reviewCount: number;
}

interface SpendingMetricCardsProps {
  summary: MonthSummary | undefined;
  categoryNames: Map<string, string>;
}

function Metric({ label, children, hint }: { label: string; children: React.ReactNode; hint?: React.ReactNode }) {
  return (
    <Card size="sm" className="min-w-0">
      <CardContent className="space-y-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        <div className="truncate text-xl font-semibold tabular-nums sm:text-2xl">{children}</div>
        {hint && <div className="truncate text-xs text-muted-foreground">{hint}</div>}
      </CardContent>
    </Card>
  );
}

/** Spent this month, change vs last month, top category, rows to review. */
export function SpendingMetricCards({ summary, categoryNames }: SpendingMetricCardsProps) {
  const { isPrivate } = usePrivacy();
  if (!summary) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-[92px] rounded-xl" />
        ))}
      </div>
    );
  }

  const up = summary.changeCents > 0;
  const pct = formatChangeRatio(summary.changeRatio);
  const top = summary.topCategory;
  const topName = top ? (top.categoryId ? (categoryNames.get(top.categoryId) ?? "Unknown") : "Uncategorised") : "—";

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Metric label={`Spent in ${monthLabel(summary.month)}`} hint={`${summary.rowCount} transactions`}>
        <Money cents={summary.spendCents} variant="plain" />
      </Metric>
      <Metric
        label="vs last month"
        hint={
          <>
            Last month <Money cents={summary.previousSpendCents} variant="plain" />
          </>
        }
      >
        <span className="inline-flex items-center gap-1">
          {summary.changeCents !== 0 &&
            (up ? (
              <ArrowUpRight aria-label="More than last month" className="size-5 text-red-600 dark:text-red-400" />
            ) : (
              <ArrowDownRight aria-label="Less than last month" className="size-5 text-emerald-600 dark:text-emerald-400" />
            ))}
          {pct && !isPrivate ? pct : <Money cents={Math.abs(summary.changeCents)} variant="plain" />}
        </span>
      </Metric>
      <Metric
        label="Top category"
        hint={top ? <Money cents={top.cents} variant="plain" /> : "No spending yet"}
      >
        <span className={cn(!top && "text-muted-foreground")}>{topName}</span>
      </Metric>
      <Metric label="To review" hint={summary.reviewCount === 1 ? "row this month" : "rows this month"}>
        {summary.reviewCount}
      </Metric>
    </div>
  );
}
