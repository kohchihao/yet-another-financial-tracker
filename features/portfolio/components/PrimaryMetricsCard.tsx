"use client";

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { createMask } from '@/features/privacy/lib/mask';
import { PrivacyButton } from '@/features/privacy/PrivacyButton';
import { usePrivacy } from '@/features/privacy/PrivacyContext';
import type { Metrics } from '@/features/portfolio/lib/calculations';
import { formatPct, formatUSD } from '@/features/portfolio/lib/calculations';
import { SummaryMetric } from './SummaryMetric';

interface PrimaryMetricsCardProps {
  metrics: Metrics | null;
}

export function PrimaryMetricsCard({ metrics }: PrimaryMetricsCardProps) {
  const { isPrivate } = usePrivacy();
  const mask = createMask(isPrivate);

  return (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
      <Card>
        <CardHeader className="pb-2 flex flex-row items-center justify-between">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Market Value
          </CardTitle>
          <PrivacyButton />
        </CardHeader>
        <CardContent>
          <p className="text-3xl font-bold tabular-nums">
            {metrics ? mask.usd(formatUSD(metrics.marketValue)) : '—'}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Capital Gain / Loss incl. fees"
            value={metrics ? mask.usd(formatUSD(metrics.capitalGainLoss)) : '—'}
            pct={metrics ? mask.plain(formatPct(metrics.capitalGainLossPct)) : undefined}
            positive={isPrivate ? null : (metrics ? metrics.capitalGainLoss >= 0 : null)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Return on Invested Capital"
            value={metrics ? mask.usd(formatUSD(metrics.roic)) : '—'}
            pct={metrics ? mask.plain(formatPct(metrics.roicPct)) : undefined}
            positive={isPrivate ? null : (metrics ? metrics.roic >= 0 : null)}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <SummaryMetric
            label="Return on Total Capital incl. fees"
            value={metrics ? mask.usd(formatUSD(metrics.returnOnTotalCapital)) : '—'}
            pct={
              metrics ? mask.plain(formatPct(metrics.returnOnTotalCapitalPct)) : undefined
            }
            positive={isPrivate ? null : (metrics ? metrics.returnOnTotalCapital >= 0 : null)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
