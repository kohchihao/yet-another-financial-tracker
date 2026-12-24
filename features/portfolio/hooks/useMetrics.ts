'use client';

import { api } from '@/convex/_generated/api';
import { deriveMetrics, type Metrics, type PortfolioSummary } from '@/features/portfolio/lib/calculations';
import { useQuery } from 'convex/react';
import { useMemo } from 'react';

export interface UseMetricsResult {
  summary: PortfolioSummary | undefined;
  metrics: Metrics | null;
}

export function useMetrics(effectivePrice: number | null): UseMetricsResult {
  const summary = useQuery(api.transactions.getPortfolioSummary);

  const metrics = useMemo(() => {
    if (!summary || effectivePrice === null) return null;
    return deriveMetrics(summary, effectivePrice);
  }, [summary, effectivePrice]);

  return {
    summary,
    metrics,
  };
}
