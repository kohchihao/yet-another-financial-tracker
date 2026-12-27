"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { deriveMetrics } from "@/features/portfolio/lib/calculations";
import { computeTotalUnits } from "@/features/portfolio/lib/trades";
import { exportToCsv } from "@/features/portfolio/lib/tradesCsv";
import { todayUtc } from "@/lib/dates";
import { downloadCsv } from "@/lib/downloadFile";
import { usePrice } from "./usePrice";

/** Everything the CSPX dashboard shows. */
export function usePortfolioViewModel() {
  const price = usePrice();
  const summary = useQuery(api.transactions.getPortfolioSummary);
  const loaded = useQuery(api.transactions.listTransactions);
  const transactions = loaded ?? [];

  return {
    price,
    summary,
    metrics: summary && price.effectivePrice !== null ? deriveMetrics(summary, price.effectivePrice) : null,
    transactions,
    tableStatus:
      loaded === undefined ? ("loading" as const) : loaded.length === 0 ? ("empty" as const) : ("ready" as const),
    /** Null until the trades have loaded. */
    unitsHeld: loaded === undefined ? null : computeTotalUnits(loaded),
    canExport: transactions.length > 0,
    exportCsv: () => downloadCsv(`cspx-transactions-${todayUtc()}.csv`, exportToCsv(transactions)),
  };
}
