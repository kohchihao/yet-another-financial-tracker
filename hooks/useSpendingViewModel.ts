'use client';

import { useQuery } from 'convex/react';
import { useState } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import { usePrivacy } from '@/context/PrivacyContext';
import { api } from '@/convex/_generated/api';
import { toCsv } from '@/lib/statements/csv';
import { dayLabel, FLAG_LABELS, formatForeign, formatSgd, monthLabel } from '@/lib/statements/format';
import { addMonths } from '@/lib/statements/spending';

export type ChartRange = '12m' | '6m' | 'ytd';
export type Tone = 'good' | 'bad' | 'warn' | 'muted' | undefined;

const LATEST_ROWS = 8;

function download(filename: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const decimal = (cents: number) => `${cents < 0 ? '-' : ''}${(Math.abs(cents) / 100).toFixed(2)}`;

export function useSpendingViewModel() {
  const [selectedMonth, setMonth] = useState<string>();
  const [range, setRange] = useState<ChartRange>('12m');
  const data = useQuery(api.statements.spendingDashboard, selectedMonth ? { month: selectedMonth } : {});
  const { isPrivate, togglePrivacy } = usePrivacy();
  const isMobile = useIsMobile();

  if (!data) return { status: 'loading' as const };

  const money = (cents: number) => (isPrivate ? 'S$****' : formatSgd(cents));
  const { month } = data;
  const previous = addMonths(month, -1);
  const changePct = data.previousMonthCents ? (data.changeCents / data.previousMonthCents) * 100 : null;
  const change = data.changeCents > 0 ? '+' + money(data.changeCents) : money(data.changeCents);

  const points = data.chart.points.filter(({ month: m }, i) =>
    range === '12m' ? true : range === '6m' ? i >= 6 : m.slice(0, 4) === month.slice(0, 4),
  );
  const describeRange = { '12m': 'Last 12 months', '6m': 'Last 6 months', ytd: `${month.slice(0, 4)} to date` }[range];

  const rows = data.rows.map((row) => ({
    id: row.id,
    date: dayLabel(row.txnDate),
    description: row.description,
    foreign: row.foreign ? formatForeign(row.foreign) : null,
    category: row.category,
    card: `${row.card.label} ··${row.card.last4}`,
    amount: money(row.amountCents),
    isFee: row.kind !== 'purchase',
    flags: row.flags.map((flag) => ({ flag, label: FLAG_LABELS[flag] })),
  }));

  return {
    status: data.hasStatements ? ('ready' as const) : ('empty' as const),
    month,
    monthOptions: data.months.map((value) => ({ value, label: monthLabel(value, true) })),
    setMonth,
    isPrivate,
    togglePrivacy,
    kpis: {
      outgoingLabel: `Outgoing, ${monthLabel(month)}`,
      outgoing: money(data.outgoingCents),
      vsLabel: `vs ${monthLabel(previous, true)}`,
      change,
      changePct:
        changePct === null || isPrivate
          ? null
          : `${changePct > 0 ? '+' : changePct < 0 ? '−' : ''}${Math.abs(changePct).toFixed(1)}%`,
      changeTone: (data.changeCents < 0 ? 'good' : data.changeCents > 0 ? 'bad' : undefined) as Tone,
      shortVs: `vs ${monthLabel(previous)}`,
      average: data.twelveMonthAvgCents === null ? '—' : money(data.twelveMonthAvgCents),
      topCategory: data.topCategory?.category ?? '—',
      topCategoryAmount: data.topCategory ? money(data.topCategory.cents) : null,
      fees: money(data.feesCents),
      feesTone: (data.feesCents > 0 ? 'bad' : undefined) as Tone,
      flagged: data.flaggedCount === 0 ? 'Nothing flagged' : `${data.flaggedCount} flagged charge${data.flaggedCount === 1 ? '' : 's'}`,
      flaggedShort: `${data.flaggedCount} flagged`,
      flaggedTone: (data.flaggedCount > 0 ? 'warn' : 'muted') as Tone,
      imported: `${data.statementsImported} of ${data.cardCount} card${data.cardCount === 1 ? '' : 's'}`,
    },
    chart: {
      range,
      setRange,
      description: `${describeRange}, all cards, SGD`,
      series: data.chart.cards.map((card, i) => ({
        key: card.id,
        name: `${card.label} ··${card.last4}`,
        // Darkest grey first on light, lightest first on dark, so every card shows on both.
        theme: { light: `var(--chart-${5 - (i % 5)})`, dark: `var(--chart-${1 + (i % 5)})` },
      })),
      // Every card gets a value in every month (0 when it had no spend), so
      // each stacked area has a point on every month label.
      points: points.map(({ month: m, byCard }) => ({
        month: monthLabel(m),
        ...Object.fromEntries(data.chart.cards.map(({ id }) => [id, (byCard[id] ?? 0) / 100])),
      })),
      // 12 labels don't fit at phone width: J F M … as board 05.
      tick: isMobile && points.length > 6 ? (label: string) => label[0] : undefined,
      showValues: !isPrivate,
    },
    rowsTitle: `Transactions · ${monthLabel(month, true)}`,
    latestRows: rows.slice(0, LATEST_ROWS),
    rowsFooter: `Showing ${Math.min(LATEST_ROWS, rows.length)} of ${rows.length} · outgoing only · refunds and payments hidden`,
    canExport: data.rows.length > 0,
    exportCsv: () =>
      download(
        `spending-${month}.csv`,
        toCsv(
          ['Txn date', 'Description', 'Category', 'Card', 'Kind', 'Amount SGD', 'Foreign', 'Flags'],
          data.rows.map((row) => [
            row.txnDate,
            row.description,
            row.category,
            `${row.card.label} ${row.card.last4}`,
            row.kind,
            decimal(row.amountCents),
            row.foreign ? formatForeign(row.foreign) : '',
            row.flags.map((flag) => FLAG_LABELS[flag]).join('; '),
          ]),
        ),
      ),
  };
}
