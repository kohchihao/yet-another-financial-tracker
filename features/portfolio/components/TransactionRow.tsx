"use client";

import { TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel";
import { useDeleteTrade } from "@/features/portfolio/hooks/useDeleteTrade";
import { formatUSD, formatUnits } from "@/features/portfolio/lib/calculations";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";

export function TransactionRow({ trade }: { trade: Doc<"transactions"> }) {
  const deletion = useDeleteTrade(trade._id);
  const mask = createMask(usePrivacy().isPrivate);

  return (
    <>
      <TableRow>
        <TableCell className="text-sm tabular-nums whitespace-nowrap">{trade.date}</TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.plain(formatUnits(trade.units))}</TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.usd(formatUSD(trade.priceUSD))}</TableCell>
        {/* Hidden on mobile */}
        <TableCell className="hidden sm:table-cell text-sm tabular-nums text-right">
          {mask.usd(formatUSD(trade.investedCapitalUSD))}
        </TableCell>
        <TableCell className="hidden sm:table-cell text-sm tabular-nums text-right">
          {mask.usd(formatUSD(trade.transactionCostUSD))}
        </TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.usd(formatUSD(trade.totalCapitalOutputUSD))}</TableCell>
        <TableCell className="text-center">
          <Badge
            variant={trade.type === "BUY" ? "default" : "destructive"}
            className="text-xs"
          >
            {trade.type}
          </Badge>
        </TableCell>
        <TableCell className="text-right">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-destructive"
            onClick={deletion.ask}
            aria-label="Delete transaction"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </TableCell>
      </TableRow>

      <DeleteConfirmDialog open={deletion.confirming} onCancel={deletion.cancel} onConfirm={deletion.confirm} />
    </>
  );
}
