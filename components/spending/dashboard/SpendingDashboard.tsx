"use client";

import { useQuery } from "convex/react";
import { useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import { buildChartSeries } from "@/lib/spending/chart";
import { monthRange } from "@/lib/spending/month";
import { useSpendingLookups } from "../useSpendingLookups";
import { CategoryBreakdown } from "./CategoryBreakdown";
import { RecentTransactions } from "./RecentTransactions";
import { ReviewCard } from "./ReviewCard";
import { SpendingAreaChart, type ChartRange } from "./SpendingAreaChart";
import { SpendingHeader } from "./SpendingHeader";
import { SpendingMetricCards } from "./SpendingMetricCards";

const RECENT_ROWS = 8;

interface SpendingDashboardProps {
  month: string;
  latestMonth: string;
  /** Header actions added by later parts (Add expense). */
  actions?: React.ReactNode;
  /** Review card action (the review dialog). */
  reviewAction?: React.ReactNode;
}

/** /dashboard/spending: one month of spending, grouped by transaction date. */
export function SpendingDashboard({ month, latestMonth, actions, reviewAction }: SpendingDashboardProps) {
  const [range, setRange] = useState<ChartRange>(6);
  const lookups = useSpendingLookups();
  const summary = useQuery(api.spending.summary.monthSummary, { month });
  const totals = useQuery(api.spending.summary.monthlyTotals, monthRange(month, range));
  const breakdown = useQuery(api.spending.summary.categoryBreakdown, { month });
  const review = useQuery(api.spending.summary.reviewCount, {});
  const recent = useQuery(api.spending.transactions.list, {
    month,
    paginationOpts: { numItems: RECENT_ROWS, cursor: null },
  });

  const chart = useMemo(
    () => (totals ? buildChartSeries(totals, lookups.categoryNames) : null),
    [totals, lookups.categoryNames],
  );
  const slots = chart?.slots ?? new Map<string, number>();

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 lg:p-6">
      <SpendingHeader month={month} latestMonth={latestMonth}>
        {actions}
      </SpendingHeader>
      <SpendingMetricCards summary={summary} categoryNames={lookups.categoryNames} />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <SpendingAreaChart
            series={chart?.series ?? []}
            rows={lookups.ready ? chart?.rows : undefined}
            range={range}
            onRangeChange={setRange}
          />
        </div>
        <CategoryBreakdown month={month} rows={breakdown} categoryNames={lookups.categoryNames} slots={slots} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 lg:col-span-2">
          <RecentTransactions
            month={month}
            rows={lookups.ready ? recent?.page : undefined}
            lookups={lookups}
            slots={slots}
          />
        </div>
        <div className="order-first min-w-0 lg:order-none">
          <ReviewCard review={review} action={reviewAction} />
        </div>
      </div>
    </div>
  );
}
