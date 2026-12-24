import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PrivacyButton } from "@/features/privacy/PrivacyButton";
import { TONE, type Tone } from "@/features/statements/components/tone";
import { cn } from "@/lib/utils";
import type { SpendingView } from "./useSpendingViewModel";

export function SpendingKpis({ kpis: k }: { kpis: SpendingView["kpis"] }) {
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
            <PrivacyButton />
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
            <Stat
              label="Top category"
              value={k.topCategoryAmount ? `${k.topCategory} · ${k.topCategoryAmount}` : k.topCategory}
            />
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
              <PrivacyButton />
            </div>
            <p className="text-3xl font-bold tabular-nums">{k.outgoing}</p>
            <p className={cn("text-sm font-medium tabular-nums", k.changeTone && TONE[k.changeTone])}>
              {k.change}
              {k.changePct && ` (${k.changePct})`} {k.shortVs}
            </p>
          </CardContent>
        </Card>
        <div className="grid grid-cols-2 gap-3">
          {[
            { label: "12-month avg", value: k.average },
            { label: "Top category", value: k.topCategory },
            { label: "Fees and FX", value: k.fees, tone: k.feesTone },
            { label: "Needs a look", value: k.flaggedShort, tone: k.flaggedTone },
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

function Stat({ label, value, tone, large }: { label: string; value: React.ReactNode; tone?: Tone; large?: boolean }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn("font-semibold tabular-nums", large ? "text-3xl" : "text-lg", tone && TONE[tone])}>{value}</p>
    </div>
  );
}
