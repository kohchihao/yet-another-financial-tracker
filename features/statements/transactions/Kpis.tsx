import { Card, CardContent } from "@/components/ui/card";
import { TONE } from "@/features/statements/components/tone";
import { cn } from "@/lib/utils";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

/** Totals over every row matching the filters. */
export function Kpis({ kpis: k }: { kpis: TransactionsView["kpis"] }) {
  return (
    <div className="hidden gap-3 md:grid md:grid-cols-4">
      {[
        { label: "Shown total", value: k.shown },
        { label: "Rows", value: k.rows },
        { label: "Fees and FX", value: k.fees, tone: k.hasFees && TONE.bad },
        { label: "Needs a look", value: k.flagged, tone: k.hasFlagged && TONE.warn },
      ].map((stat) => (
        <Card key={stat.label} size="sm">
          <CardContent className="space-y-0.5">
            <p className="text-xs text-muted-foreground">{stat.label}</p>
            <p className={cn("text-lg font-semibold tabular-nums", stat.tone)}>{stat.value}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
