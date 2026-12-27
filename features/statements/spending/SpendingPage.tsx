"use client";

import { NoStatements } from "@/features/statements/components/NoStatements";
import { REFRESHING } from "@/features/statements/components/refreshing";
import { cn } from "@/lib/utils";
import { LatestRows } from "./LatestRows";
import { MonthSelect } from "./MonthSelect";
import { OutgoingChart } from "./OutgoingChart";
import { SpendingKpis } from "./SpendingKpis";
import { useSpendingViewModel } from "./useSpendingViewModel";

/** /dashboard/spending: one month of credit card spending. */
export function SpendingPage() {
  const vm = useSpendingViewModel();
  if (vm.status === "loading") return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="w-full space-y-6 px-4 py-6">
      <div className="flex justify-end">
        <MonthSelect month={vm.month} />
      </div>
      {vm.status === "empty" ? (
        <NoStatements />
      ) : (
        <div aria-busy={vm.isRefreshing || undefined} className={cn("space-y-6", REFRESHING)}>
          <SpendingKpis kpis={vm.kpis} />
          <OutgoingChart chart={vm.chart} />
          <LatestRows latest={vm.latest} />
        </div>
      )}
    </div>
  );
}
