"use client";

import { Download, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PrivacyButton } from "@/features/privacy/PrivacyButton";
import { REFRESHING } from "@/features/statements/components/refreshing";
import { NoStatements } from "@/features/statements/components/NoStatements";
import { cn } from "@/lib/utils";
import { BulkBar } from "./BulkBar";
import { Filters } from "./Filters";
import { Kpis } from "./Kpis";
import { Pager } from "./Pager";
import { StatementSummary } from "./StatementSummary";
import { TransactionsList } from "./TransactionsList";
import { TransactionsTable } from "./TransactionsTable";
import { useStatementTransactionsViewModel } from "./useStatementTransactionsViewModel";

/** /dashboard/transactions: credit card rows. CSPX trades are in features/portfolio. */
export function StatementTransactionsPage() {
  const vm = useStatementTransactionsViewModel();
  if (vm.status === "loading") return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  if (vm.status === "empty") {
    return (
      <div className="w-full px-4 py-6">
        <NoStatements />
      </div>
    );
  }
  return (
    <div className="w-full space-y-4 px-4 py-6">
      <div className="flex items-start justify-between gap-3">
        <div className="max-md:hidden">
          <h1 className="text-xl font-semibold">Transactions</h1>
          <p className="text-sm text-muted-foreground">{vm.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 max-md:ml-auto">
          <PrivacyButton />
          <Button variant="outline" size="sm" onClick={vm.exportCsv} disabled={vm.exporting}>
            <Download className="mr-1 h-4 w-4" />
            {vm.exporting ? "Exporting…" : "Export CSV"}
          </Button>
        </div>
      </div>
      <Kpis kpis={vm.kpis} />
      <Filters filters={vm.filters} />
      {vm.statement && <StatementSummary statement={vm.statement} />}
      <div className="flex justify-between text-sm md:hidden">
        <span className="text-muted-foreground">{vm.summary.rows}</span>
        <span className="font-semibold tabular-nums">{vm.summary.total}</span>
      </div>
      {vm.notice && (
        <div
          role={vm.notice.kind === "error" ? "alert" : "status"}
          className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm"
        >
          <span className={cn(vm.notice.kind === "error" && "text-destructive")}>{vm.notice.text}</span>
          <Button variant="ghost" size="icon-xs" aria-label="Dismiss" onClick={vm.dismissNotice}>
            <X />
          </Button>
        </div>
      )}
      {vm.bulk.count > 0 && <BulkBar bulk={vm.bulk} />}
      {vm.rows.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No transactions match these filters</CardTitle>
            <CardDescription>Try another month, card, statement or category, or change the search.</CardDescription>
            <CardAction>
              <Button variant="outline" size="sm" onClick={vm.filters.clear}>
                Clear filters
              </Button>
            </CardAction>
          </CardHeader>
        </Card>
      ) : (
        <div aria-busy={vm.isRefreshing || undefined} className={cn("space-y-4", REFRESHING)}>
          <TransactionsTable
            rows={vm.rows}
            selection={vm.selection}
            sorting={vm.sorting}
            categoryMenu={vm.categoryMenu}
          />
          <TransactionsList rows={vm.rows} categoryMenu={vm.categoryMenu} />
          <Pager pager={vm.pager} />
        </div>
      )}
    </div>
  );
}
