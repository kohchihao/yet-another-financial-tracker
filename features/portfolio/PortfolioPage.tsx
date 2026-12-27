"use client";

import { Separator } from "@/components/ui/separator";
import { ApiKeysDialog } from "@/features/mcp/ApiKeysDialog";
import { AddTransactionSheet } from "./components/AddTransactionSheet";
import { ExportButton } from "./components/ExportButton";
import { ImportDialog } from "./components/ImportDialog";
import { PrimaryMetrics } from "./components/PrimaryMetrics";
import { SecondaryMetrics } from "./components/SecondaryMetrics";
import { TransactionTable } from "./components/TransactionTable";
import { usePortfolioViewModel } from "./hooks/usePortfolioViewModel";

/** /dashboard: the CSPX position and its trades. */
export function PortfolioPage() {
  const vm = usePortfolioViewModel();
  return (
    <div className="w-full px-4 py-6 space-y-6">
      <PrimaryMetrics metrics={vm.metrics} />
      <SecondaryMetrics price={vm.price} summary={vm.summary} metrics={vm.metrics} />

      <Separator />

      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-sm font-semibold">Transactions</h2>
        <div className="flex items-center gap-2 flex-wrap">
          <ApiKeysDialog />
          <ExportButton onExport={vm.exportCsv} disabled={!vm.canExport} />
          <ImportDialog />
          <AddTransactionSheet unitsHeld={vm.unitsHeld} />
        </div>
      </div>

      <TransactionTable status={vm.tableStatus} transactions={vm.transactions} />
    </div>
  );
}
