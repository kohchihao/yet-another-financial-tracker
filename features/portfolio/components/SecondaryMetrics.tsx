import type { PriceState } from "@/features/portfolio/hooks/usePrice";
import { formatUnits, formatUSD, type Metrics, type PortfolioSummary } from "@/features/portfolio/lib/calculations";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { MetricCard } from "./MetricCard";
import { PriceCard } from "./PriceCard";

interface SecondaryMetricsProps {
  price: PriceState;
  summary: PortfolioSummary | undefined;
  metrics: Metrics | null;
}

/** The price, units held and cost figures. A dash stands for a figure that hasn't loaded. */
export function SecondaryMetrics({ price, summary, metrics }: SecondaryMetricsProps) {
  const mask = createMask(usePrivacy().isPrivate);
  const usd = (value: number | undefined) => (value === undefined ? "—" : mask.usd(formatUSD(value)));

  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2 sm:col-span-1">
        <PriceCard priceState={price} />
      </div>
      <MetricCard
        className="sm:col-span-1"
        label="Total Units Held"
        value={summary ? mask.plain(formatUnits(summary.totalUnits)) : "—"}
      />
      <MetricCard label="Avg Cost / Unit" value={usd(metrics?.avgCostPerUnit)} />
      <MetricCard label="Avg Cost / Unit w/ Fees" value={usd(metrics?.avgCostPerUnitWithFees)} />
      <MetricCard label="Total Invested Capital" value={usd(summary?.totalInvestedCapital)} />
      <MetricCard label="Total Transaction Costs" value={usd(summary?.totalTransactionCost)} />
    </div>
  );
}
