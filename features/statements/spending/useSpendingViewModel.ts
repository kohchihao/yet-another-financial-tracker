"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useLastDefined } from "@/hooks/useLastDefined";
import { api } from "@/convex/_generated/api";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import type { Tone } from "@/features/statements/components/tone";
import { toCsv } from "@/features/statements/lib/csv";
import { cardName, FLAG_LABELS, formatSgd, monthLabel } from "@/features/statements/lib/format";
import { toCsvCells, toRowView } from "@/features/statements/lib/rowView";
import { addMonths } from "@/features/statements/lib/spending";
import { downloadCsv } from "@/lib/downloadFile";

export type ChartRange = "12m" | "6m" | "ytd";
/** The loaded view model. Components take the part they show, for example `SpendingView["kpis"]`. */
export type SpendingView = Extract<ReturnType<typeof useSpendingViewModel>, { kpis: unknown }>;

const LATEST_ROWS = 8;

const toneIf = (condition: boolean, tone: Tone): Tone | undefined => (condition ? tone : undefined);

export function useSpendingViewModel() {
  const [selectedMonth, setMonth] = useState<string>();
  const [range, setRange] = useState<ChartRange>("12m");
  const result = useQuery(api.statements.spendingDashboard, selectedMonth ? { month: selectedMonth } : {});
  // Keep the last month on screen while the next one loads.
  const data = useLastDefined(result ?? undefined);
  const { isPrivate } = usePrivacy();
  const isMobile = useIsMobile();

  if (!data) return { status: "loading" as const };

  const mask = createMask(isPrivate);
  const money = (cents: number) => mask.sgd(formatSgd(cents));
  const { month } = data;
  const previous = addMonths(month, -1);
  const changePct = data.previousMonthCents ? (data.changeCents / data.previousMonthCents) * 100 : null;
  const change = data.changeCents > 0 ? "+" + money(data.changeCents) : money(data.changeCents);

  const points = data.chart.points.filter(({ month: m }, i) =>
    range === "12m" ? true : range === "6m" ? i >= 6 : m.slice(0, 4) === month.slice(0, 4),
  );
  const describeRange = { "12m": "Last 12 months", "6m": "Last 6 months", ytd: `${month.slice(0, 4)} to date` }[range];

  const rows = data.rows.map((row) => ({
    ...toRowView(row, money),
    id: row.id,
    flags: row.flags.map((flag) => ({ flag, label: FLAG_LABELS[flag] })),
  }));

  return {
    status: data.hasStatements ? ("ready" as const) : ("empty" as const),
    /** The figures on screen are from before the last month change. The new ones are loading. */
    isRefreshing: result === undefined,
    month: {
      value: selectedMonth ?? month,
      options: data.months.map((value) => ({ value, label: monthLabel(value, true) })),
      set: setMonth,
    },
    kpis: {
      outgoingLabel: `Outgoing, ${monthLabel(month)}`,
      outgoing: money(data.outgoingCents),
      vsLabel: `vs ${monthLabel(previous, true)}`,
      change,
      changePct:
        changePct === null || isPrivate
          ? null
          : `${changePct > 0 ? "+" : changePct < 0 ? "−" : ""}${Math.abs(changePct).toFixed(1)}%`,
      changeTone: toneIf(data.changeCents < 0, "good") ?? toneIf(data.changeCents > 0, "bad"),
      shortVs: `vs ${monthLabel(previous)}`,
      average: data.twelveMonthAvgCents === null ? "—" : money(data.twelveMonthAvgCents),
      topCategory: data.topCategory?.category ?? "—",
      topCategoryAmount: data.topCategory ? money(data.topCategory.cents) : null,
      fees: money(data.feesCents),
      feesTone: toneIf(data.feesCents > 0, "bad"),
      flagged:
        data.flaggedCount === 0
          ? "Nothing flagged"
          : `${data.flaggedCount} flagged charge${data.flaggedCount === 1 ? "" : "s"}`,
      flaggedShort: `${data.flaggedCount} flagged`,
      flaggedTone: toneIf(data.flaggedCount > 0, "warn") ?? "muted",
      imported: `${data.statementsImported} of ${data.cardCount} card${data.cardCount === 1 ? "" : "s"}`,
    },
    chart: {
      range,
      setRange,
      description: `${describeRange}, all cards, SGD`,
      series: data.chart.cards.map((card, i) => ({
        key: card.id,
        name: cardName(card),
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
    latest: {
      title: `Transactions · ${monthLabel(month, true)}`,
      rows: rows.slice(0, LATEST_ROWS),
      footer: `Showing ${Math.min(LATEST_ROWS, rows.length)} of ${rows.length} · outgoing only · refunds and payments hidden`,
      canExport: data.rows.length > 0,
      exportCsv: () =>
        downloadCsv(
          `spending-${month}.csv`,
          toCsv(
            ["Txn date", "Description", "Category", "Card", "Kind", "Amount SGD", "Foreign", "Flags"],
            data.rows.map((row) => {
              const { card, amount, foreign, flags } = toCsvCells(row);
              return [row.txnDate, row.description, row.category, card, row.kind, amount, foreign, flags];
            }),
          ),
        ),
    },
  };
}
