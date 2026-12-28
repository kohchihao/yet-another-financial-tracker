"use client";

import { useRef } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RefreshCw } from "lucide-react";
import { formatUSD } from "@/features/portfolio/lib/calculations";
import type { PriceView } from "@/features/portfolio/hooks/usePrice";

export function PriceCard({ price }: { price: PriceView }) {
  const { effectivePrice, fetchedAt, isLoading, error, refresh, override } = price;
  const inputRef = useRef<HTMLInputElement>(null);

  function clearOverride() {
    override.clear();
    inputRef.current?.blur();
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium text-muted-foreground">CSPX Price (USD)</CardTitle>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            onClick={() => void refresh()}
            disabled={isLoading}
            aria-label="Refresh price"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="text-2xl font-bold tabular-nums">
          {effectivePrice !== null ? formatUSD(effectivePrice) : "—"}
          {override.isActive && (
            <span className="ml-2 text-xs font-normal text-amber-600 dark:text-amber-400">override</span>
          )}
        </div>
        {fetchedAt && (
          <p className="text-xs text-muted-foreground">Fetched {new Date(fetchedAt).toLocaleTimeString()}</p>
        )}
        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex gap-1.5">
          <Input
            ref={inputRef}
            type="text"
            inputMode="decimal"
            placeholder="Override price..."
            value={override.draft}
            onChange={(e) => override.type(e.target.value)}
            onBlur={override.apply}
            onKeyDown={(e) => {
              if (e.key === "Enter") override.apply();
              if (e.key === "Escape") clearOverride();
            }}
            className="h-7 text-sm"
          />
          {override.isActive && (
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={clearOverride}>
              Clear
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
