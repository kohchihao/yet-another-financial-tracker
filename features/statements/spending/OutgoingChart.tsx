import { Area, AreaChart, CartesianGrid, XAxis } from "recharts";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ChartRange, SpendingView } from "./useSpendingViewModel";

/** Outgoing per month, one stacked area per card. */
export function OutgoingChart({ chart }: { chart: SpendingView["chart"] }) {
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
