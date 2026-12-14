"use client";

import { useConvex } from "convex/react";
import { Download, Inbox } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { exportSpendingCsv } from "@/lib/spending/csv";
import { filtersToQueryArgs, type TransactionFilterState } from "@/lib/spending/filters";
import { cn } from "@/lib/utils";
import { PrivacyToggle } from "../PrivacyToggle";
import type { SpendingLookups } from "../useSpendingLookups";

interface TransactionsHeaderProps {
  filters: TransactionFilterState;
  lookups: SpendingLookups;
  /** Extra actions, e.g. Add expense. */
  children?: React.ReactNode;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

/** Title row: privacy, Export CSV (the filtered set, in the sheet's columns), Import. */
export function TransactionsHeader({ filters, lookups, children }: TransactionsHeaderProps) {
  const convex = useConvex();
  const [exporting, setExporting] = useState(false);

  async function exportCsv() {
    setExporting(true);
    try {
      const args = filtersToQueryArgs(filters) as {
        sourceId?: Id<"fundingSources">;
        categoryId?: Id<"categories">;
      };
      const { rows, capped } = await convex.query(api.spending.transactions.exportRows, args);
      const csv = exportSpendingCsv(
        rows.map((row) => {
          const source = lookups.sourceById.get(row.sourceId);
          return {
            statementMonth: row.statementMonth,
            sourceName: source?.name ?? "Unknown",
            last4: source?.last4,
            txnDate: row.txnDate,
            postDate: row.postDate,
            description: row.description,
            categoryName: row.categoryId ? (lookups.categoryNames.get(row.categoryId) ?? null) : null,
            foreignCurrency: row.foreignCurrency,
            foreignAmount: row.foreignAmount,
            amountCents: row.amountCents,
            type: row.type,
          };
        }),
      );
      download(`spending${filters.month ? `-${filters.month}` : ""}.csv`, csv);
      if (capped) toast.warning(`Exported the first ${rows.length} rows. Narrow the filters to export the rest.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h1 className="text-base font-semibold">Transactions</h1>
      <div className="flex items-center gap-2">
        <PrivacyToggle />
        <Button variant="outline" onClick={exportCsv} disabled={exporting || !lookups.ready}>
          <Download /> Export CSV
        </Button>
        <a href="/dashboard/spending/import" className={cn(buttonVariants({ variant: "outline" }))}>
          <Inbox /> Import
        </a>
        {children}
      </div>
    </div>
  );
}
