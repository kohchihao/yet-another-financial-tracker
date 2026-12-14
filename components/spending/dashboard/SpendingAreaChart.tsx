"use client";

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { usePrivacy } from "@/context/PrivacyContext";
import { formatSgd } from "@/convex/lib/spending/money";
import type { ChartRow, SeriesKey } from "@/lib/spending/chart";
import { compactSgd } from "@/lib/spending/format";
import { monthLabel, shortMonthLabel } from "@/lib/spending/month";

export type ChartRange = 6 | 12;

interface SpendingAreaChartProps {
  series: SeriesKey[];
  rows: ChartRow[] | undefined;
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
}

/** Monthly spend stacked by category (top 5 over the range, then Other). */
export function SpendingAreaChart({ series, rows, range, onRangeChange }: SpendingAreaChartProps) {
  const { isPrivate } = usePrivacy();
  const config: ChartConfig = Object.fromEntries(series.map((s) => [s.key, { label: s.label, color: s.color }]));

  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle>Spending by category</CardTitle>
        <CardDescription>By transaction date, last {range} months</CardDescription>
        <CardAction>
          <ToggleGroup
            multiple={false}
            value={[String(range)]}
            onValueChange={(value) => value[0] && onRangeChange(Number(value[0]) as ChartRange)}
            variant="outline"
            size="sm"
            aria-label="Chart range"
          >
            <ToggleGroupItem value="6">6 mo</ToggleGroupItem>
            <ToggleGroupItem value="12">12 mo</ToggleGroupItem>
          </ToggleGroup>
        </CardAction>
      </CardHeader>
      <CardContent className="px-2 sm:px-6">
        {!rows ? (
          <Skeleton className="h-[260px] w-full" />
        ) : (
          <ChartContainer config={config} className="aspect-auto h-[260px] w-full">
            <AreaChart data={rows} margin={{ left: 4, right: 8, top: 8 }}>
              <CartesianGrid vertical={false} />
              <XAxis
                dataKey="month"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={16}
                tickFormatter={(value: string) => shortMonthLabel(value)}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={52}
                tickFormatter={(value: number) => (isPrivate ? "" : compactSgd(value))}
              />
              <ChartTooltip
                cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
                content={
                  <ChartTooltipContent
                    indicator="dot"
                    labelFormatter={(_, payload) => monthLabel(String(payload?.[0]?.payload?.month ?? ""))}
                    formatter={(value, name, item) => (
                      <div className="flex w-full items-center justify-between gap-4">
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                          <span className="size-2 rounded-full" style={{ background: item.color }} />
                          {config[String(name)]?.label ?? String(name)}
                        </span>
                        <span className="font-medium tabular-nums text-foreground">
                          {isPrivate ? "S$****" : formatSgd(Math.round(Number(value) * 100))}
                        </span>
                      </div>
                    )}
                  />
                }
              />
              {/* Draw the largest series first so it sits at the bottom of the stack. */}
              {series.map((s) => (
                <Area
                  key={s.key}
                  dataKey={s.key}
                  type="monotone"
                  stackId="spend"
                  fill={s.color}
                  fillOpacity={0.85}
                  stroke="var(--card)"
                  strokeWidth={2}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ChartContainer>
        )}
        {series.length > 0 && (
          <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs" aria-label="Legend">
            {series.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5">
                <span aria-hidden className="size-2.5 rounded-sm" style={{ background: s.color }} />
                {s.label}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
