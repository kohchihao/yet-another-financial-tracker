"use client";

import { Plus } from "lucide-react";
import { FormField } from "@/components/FormField";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAddTrade } from "@/features/portfolio/hooks/useAddTrade";
import { formatUSD } from "@/features/portfolio/lib/calculations";
import type { TradeType } from "@/features/portfolio/lib/trades";

const TYPES: { type: TradeType; activeClass: string }[] = [
  { type: "BUY", activeClass: "bg-primary text-primary-foreground" },
  { type: "SELL", activeClass: "bg-destructive text-destructive-foreground" },
];

function DerivedFigure({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums font-medium">{formatUSD(value)}</span>
    </div>
  );
}

export function AddTransactionSheet({ unitsHeld }: { unitsHeld: number | null }) {
  const vm = useAddTrade(unitsHeld);
  return (
    <Sheet open={vm.open} onOpenChange={vm.setOpen}>
      <SheetTrigger className={buttonVariants({ size: "sm" })}>
        <Plus className="h-4 w-4 mr-1" />
        Add Transaction
      </SheetTrigger>
      <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto ">
        <SheetHeader>
          <SheetTitle>Add Transaction</SheetTitle>
        </SheetHeader>

        <form onSubmit={vm.submit} className="mt-6 space-y-5 px-4">
          <div className="space-y-1.5">
            <Label>Type</Label>
            <div className="flex rounded-md overflow-hidden border">
              {TYPES.map(({ type, activeClass }) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => vm.setField("type", type)}
                  className={`flex-1 py-2 text-sm font-medium transition-colors ${
                    vm.form.type === type ? activeClass : "bg-background text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <FormField
            id="date"
            label="Date"
            type="date"
            value={vm.form.date}
            onChange={(e) => vm.setField("date", e.target.value)}
            required
          />
          <FormField
            id="price"
            label="Price (USD)"
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={vm.form.price}
            onChange={(e) => vm.setField("price", e.target.value)}
            required
          />
          <FormField
            id="units"
            label="Units"
            type="text"
            inputMode="decimal"
            placeholder="0.0000"
            value={vm.form.units}
            onChange={(e) => vm.setField("units", e.target.value)}
            required
          >
            {vm.oversell && (
              <p className="text-xs text-destructive">
                You hold {vm.oversell.held} units — cannot sell {vm.oversell.selling}.
              </p>
            )}
          </FormField>
          <FormField
            id="cost"
            label="Transaction Cost (USD)"
            type="text"
            inputMode="decimal"
            placeholder="0.00"
            value={vm.form.cost}
            onChange={(e) => vm.setField("cost", e.target.value)}
          />

          <div className="rounded-md bg-muted/50 p-3 space-y-2">
            <DerivedFigure label="Invested Capital" value={vm.investedCapital} />
            <DerivedFigure label="Total Capital Output" value={vm.totalOutput} />
          </div>

          {vm.error && (
            <p role="alert" className="text-sm text-destructive">
              {vm.error}
            </p>
          )}

          <Button type="submit" className="w-full" disabled={!vm.canSubmit}>
            {vm.submitting ? "Saving..." : "Save Transaction"}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
