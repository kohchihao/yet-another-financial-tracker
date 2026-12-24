import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatPct, formatUSD, type Metrics } from "@/features/portfolio/lib/calculations";
import { createMask } from "@/features/privacy/lib/mask";
import { PrivacyButton } from "@/features/privacy/PrivacyButton";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { MetricCard } from "./MetricCard";

/** Market value and the three returns. `metrics` is null until the trades and the price have loaded. */
export function PrimaryMetrics({ metrics }: { metrics: Metrics | null }) {
  const { isPrivate } = usePrivacy();
  const mask = createMask(isPrivate);

  const gain = (label: string, usd: keyof Metrics, pct: keyof Metrics) => (
    <MetricCard
      label={label}
      value={metrics ? mask.usd(formatUSD(metrics[usd])) : "—"}
      pct={metrics ? mask.plain(formatPct(metrics[pct])) : undefined}
      // No colour in privacy mode: it would give away a loss.
      positive={metrics && !isPrivate ? metrics[usd] >= 0 : null}
    />
  );

  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-medium text-muted-foreground">Market Value</CardTitle>
          <PrivacyButton />
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-bold tabular-nums">
            {metrics ? mask.usd(formatUSD(metrics.marketValue)) : "—"}
          </p>
        </CardContent>
      </Card>
      {gain("Capital Gain / Loss incl. fees", "capitalGainLoss", "capitalGainLossPct")}
      {gain("Return on Invested Capital", "roic", "roicPct")}
      {gain("Return on Total Capital incl. fees", "returnOnTotalCapital", "returnOnTotalCapitalPct")}
    </div>
  );
}
