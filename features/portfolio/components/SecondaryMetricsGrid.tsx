"use client";

import { Card, CardContent } from "@/components/ui/card";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { formatUSD, formatUnits } from "@/features/portfolio/lib/calculations";
import type { PriceState } from "@/features/portfolio/hooks/usePrice";
import type { Metrics, PortfolioSummary } from "@/features/portfolio/lib/calculations";
import { SummaryMetric } from "./SummaryMetric";
import { PriceCard } from "./PriceCard";

interface SecondaryMetricsGridProps {
  priceState: PriceState;
  summary: PortfolioSummary | undefined;
  metrics: Metrics | null;
}

export function SecondaryMetricsGrid({
  priceState,
  summary,
  metrics,
}: SecondaryMetricsGridProps) {
  const mask = createMask(usePrivacy().isPrivate);

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2 sm:col-span-1">
        <PriceCard priceState={priceState} />
      </div>

      <Card className="sm:col-span-1">
        <CardContent className="pt-4">
          <SummaryMetric
            label="Total Units Held"
            value={summary ? mask.plain(formatUnits(summary.totalUnits)) : "—"}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Avg Cost / Unit"
            value={metrics ? mask.usd(formatUSD(metrics.avgCostPerUnit)) : "—"}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Avg Cost / Unit w/ Fees"
            value={metrics ? mask.usd(formatUSD(metrics.avgCostPerUnitWithFees)) : "—"}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Total Invested Capital"
            value={summary ? mask.usd(formatUSD(summary.totalInvestedCapital)) : "—"}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Total Transaction Costs"
            value={summary ? mask.usd(formatUSD(summary.totalTransactionCost)) : "—"}
          />
        </CardContent>
      </Card>
    </div>
  );
}
