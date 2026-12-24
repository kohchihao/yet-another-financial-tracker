import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface MetricCardProps {
  label: string;
  value: string;
  pct?: string;
  /** Green for true, red for false, plain otherwise. */
  positive?: boolean | null;
  className?: string;
}

/** A card with one labelled figure and, for gains, its percentage. */
export function MetricCard({ label, value, pct, positive = null, className }: MetricCardProps) {
  const color =
    positive === null
      ? ""
      : positive
        ? "text-emerald-600 dark:text-emerald-400"
        : "text-red-600 dark:text-red-400";
  return (
    <Card className={className}>
      <CardContent className="pt-4">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{label}</p>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className={cn("text-base font-semibold tabular-nums", color)}>{value}</span>
            {pct !== undefined && <span className={cn("text-sm font-medium tabular-nums", color)}>{pct}</span>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
