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
  const transactions = useQuery(api.transactions.listTransactions) ?? [];

  return {
    price,
    summary,
    metrics: summary && price.effectivePrice !== null ? deriveMetrics(summary, price.effectivePrice) : null,
    transactions,
    unitsHeld: computeTotalUnits(transactions),
    canExport: transactions.length > 0,
    exportCsv: () => downloadCsv(`cspx-transactions-${todayUtc()}.csv`, exportToCsv(transactions)),
  };
}
