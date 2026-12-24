'use client';

import { Download, Eye, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { Area, AreaChart, CartesianGrid, XAxis } from 'recharts';
import { Button } from '@/components/ui/button';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useSpendingViewModel, type ChartRange, type Tone } from './useSpendingViewModel';
import { cn } from '@/lib/utils';
import { FlagPill } from '@/features/statements/components/FlagPill';

type Ready = Extract<ReturnType<typeof useSpendingViewModel>, { kpis: unknown }>;

export const TONE: Record<NonNullable<Tone>, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  bad: 'text-red-600 dark:text-red-400',
  warn: 'text-amber-700 dark:text-amber-400',
  muted: 'text-muted-foreground',
};

function Stat({ label, value, tone, large }: { label: string; value: React.ReactNode; tone?: Tone; large?: boolean }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('font-semibold tabular-nums', large ? 'text-3xl' : 'text-lg', tone && TONE[tone])}>{value}</p>
    </div>
  );
}

function MonthSelect({ vm }: { vm: Ready }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground max-md:w-full">
      <span className="max-md:sr-only">Month</span>
      <select
        aria-label="Month"
        value={vm.month}
        onChange={(e) => vm.setMonth(e.target.value)}
        className="h-9 rounded-md border bg-transparent px-2 text-sm text-foreground max-md:w-full"
      >
        {vm.monthOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PrivacyButton({ vm }: { vm: { isPrivate: boolean; togglePrivacy: () => void } }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-6 w-6 text-muted-foreground"
      onClick={vm.togglePrivacy}
      aria-label={vm.isPrivate ? 'Show values' : 'Hide values'}
    >
      {vm.isPrivate ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </Button>
  );
}

function Kpis({ vm }: { vm: Ready }) {
  const k = vm.kpis;
  const change = (
    <>
      {k.change} {k.changePct && <span className="text-sm font-medium">{k.changePct}</span>}
    </>
  );
  return (
    <>
      {/* Desktop: four cards, as board 01. */}
      <div className="hidden gap-3 md:grid md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-0">
            <CardTitle className="text-sm font-medium text-muted-foreground">{k.outgoingLabel}</CardTitle>
            <PrivacyButton vm={vm} />
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold tabular-nums">{k.outgoing}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3">
            <Stat label={k.vsLabel} value={change} tone={k.changeTone} />
            <Stat label="12-month avg" value={k.average} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3">
            <Stat label="Top category" value={k.topCategoryAmount ? `${k.topCategory} · ${k.topCategoryAmount}` : k.topCategory} />
            <Stat label="Fees and FX charges" value={k.fees} tone={k.feesTone} />
          </CardContent>
        </Card>
        <Card>
          <CardContent className="space-y-3">
            <Stat label="Needs a look" value={k.flagged} tone={k.flaggedTone} />
            <Stat label="Statements imported" value={k.imported} />
          </CardContent>
        </Card>
      </div>
      {/* Mobile: hero plus a 2×2 grid, as board 05. */}
      <div className="space-y-3 md:hidden">
        <Card>
          <CardContent className="space-y-1">
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">{k.outgoingLabel}</p>
              <PrivacyButton vm={vm} />
            </div>
            <p className="text-3xl font-bold tabular-nums">{k.outgoing}</p>
            <p className={cn('text-sm font-medium tabular-nums', k.changeTone && TONE[k.changeTone])}>
              {k.change}
              {k.changePct && ` (${k.changePct})`} {k.shortVs}
            </p>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: '12-month avg', value: k.average },
            { label: 'Top category', value: k.topCategory },
            { label: 'Fees and FX', value: k.fees, tone: k.feesTone },
            { label: 'Needs a look', value: k.flaggedShort, tone: k.flaggedTone },
          ].map((stat) => (
            <Card key={stat.label} size="sm">
              <CardContent>
                <Stat {...stat} />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}

function OutgoingChart({ vm }: { vm: Ready }) {
  const { chart } = vm;
  const config: ChartConfig = Object.fromEntries(chart.series.map((s) => [s.key, { label: s.name, theme: s.theme }]));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Outgoing by month</CardTitle>
        <CardDescription>{chart.description}</CardDescription>
        <CardAction>
          <ToggleGroup
            multiple={false}
            value={[chart.range]}
            onValueChange={(value) => value[0] && chart.setRange(value[0] as ChartRange)}
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="12m">12 months</ToggleGroupItem>
            <ToggleGroupItem value="6m">6 months</ToggleGroupItem>
            <ToggleGroupItem value="ytd">YTD</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent>
        <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
          <AreaChart data={chart.points} margin={{ left: 0, right: 0 }}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="month"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              interval={0}
              padding={{ left: 14, right: 14 }}
              tickFormatter={chart.tick}
            />
            {chart.showValues && (
              <ChartTooltip content={<ChartTooltipContent indicator="dot" />} />
            )}
            {chart.series.map((s) => (
              <Area
                key={s.key}
                dataKey={s.key}
                name={s.name}
                type="monotone"
                stackId="cards"
                fill={`var(--color-${s.key})`}
                stroke={`var(--color-${s.key})`}
                fillOpacity={0.9}
                // Animating a range change morphs the old months' points onto the new labels.
                isAnimationActive={false}
              />
            ))}
            <ChartLegend
              content={<ChartLegendContent className="flex-wrap justify-start gap-x-4 gap-y-1 text-muted-foreground" />}
            />
          </AreaChart>
        </ChartContainer>
      </CardContent>
    </Card>
  );
}

function LatestRows({ vm }: { vm: Ready }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{vm.rowsTitle}</h2>
        <Button variant="outline" size="sm" onClick={vm.exportCsv} disabled={!vm.canExport}>
          <Download className="mr-1 h-4 w-4" />
          Export CSV
        </Button>
      </div>
      <div className="hidden overflow-hidden rounded-lg border md:block">
        <Table>
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>Txn date</TableHead>
              <TableHead>Description</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>Card</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Flag</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vm.latestRows.map((row) => (
              <TableRow key={row.id}>
                <TableCell>{row.date}</TableCell>
                <TableCell>
                  {row.description}
                  {row.foreign && <span className="text-muted-foreground"> · {row.foreign}</span>}
                </TableCell>
                <TableCell>{row.category}</TableCell>
                <TableCell className="text-muted-foreground">{row.card}</TableCell>
                <TableCell className={cn('text-right tabular-nums', row.isFee && TONE.bad)}>{row.amount}</TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    {row.flags.map((f) => (
                      <FlagPill key={f.flag} {...f} />
                    ))}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y md:hidden">
        {vm.latestRows.map((row) => (
          <li key={row.id} className="space-y-1 py-3">
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium">{row.description}</span>
              <span className={cn('tabular-nums', row.isFee && TONE.bad)}>{row.amount}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {[row.date, row.category, row.card, row.foreign].filter(Boolean).join(' · ')}
            </p>
            {row.flags.length > 0 && (
              <div className="flex gap-1">
                {row.flags.map((f) => (
                  <FlagPill key={f.flag} {...f} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">{vm.rowsFooter}</p>
    </section>
  );
}

export function NoStatements() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>No statements yet</CardTitle>
        <CardDescription>
          Statements are imported by AI agents over MCP (see AI access on the CSPX Tracker page). Add the cards they
          belong to in <Link href="/dashboard/settings/cards" className="underline underline-offset-2">Settings › Cards</Link> first.
        </CardDescription>
      </CardHeader>
    </Card>
  );
}

export function SpendingPage() {
  const vm = useSpendingViewModel();
  if (vm.status === 'loading') return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="w-full space-y-6 px-4 py-6">
      <div className="flex justify-end">
        <MonthSelect vm={vm} />
      </div>
      {vm.status === 'empty' ? (
        <NoStatements />
      ) : (
        <>
          <Kpis vm={vm} />
          <OutgoingChart vm={vm} />
          <LatestRows vm={vm} />
        </>
      )}
    </div>
  );
}
