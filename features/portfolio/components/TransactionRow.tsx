"use client";

import { useState } from "react";
import { TableCell, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Trash2 } from "lucide-react";
import { DeleteConfirmDialog } from "./DeleteConfirmDialog";
import { formatUSD, formatUnits } from "@/features/portfolio/lib/calculations";
import { createMask } from "@/features/privacy/lib/mask";
import { usePrivacy } from "@/features/privacy/PrivacyContext";
import type { Id } from "@/convex/_generated/dataModel";

interface TransactionRowProps {
  id: Id<"transactions">;
  date: string;
  type: "BUY" | "SELL";
  priceUSD: number;
  units: number;
  transactionCostUSD: number;
  investedCapitalUSD: number;
  totalCapitalOutputUSD: number;
}

export function TransactionRow({
  id,
  date,
  type,
  priceUSD,
  units,
  transactionCostUSD,
  investedCapitalUSD,
  totalCapitalOutputUSD,
}: TransactionRowProps) {
  const [deleteId, setDeleteId] = useState<Id<"transactions"> | null>(null);
  const mask = createMask(usePrivacy().isPrivate);

  return (
    <>
      <TableRow>
        <TableCell className="text-sm tabular-nums whitespace-nowrap">{date}</TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.plain(formatUnits(units))}</TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.usd(formatUSD(priceUSD))}</TableCell>
        {/* Hidden on mobile */}
        <TableCell className="hidden sm:table-cell text-sm tabular-nums text-right">
          {mask.usd(formatUSD(investedCapitalUSD))}
        </TableCell>
        <TableCell className="hidden sm:table-cell text-sm tabular-nums text-right">
          {mask.usd(formatUSD(transactionCostUSD))}
        </TableCell>
        <TableCell className="text-sm tabular-nums text-right">{mask.usd(formatUSD(totalCapitalOutputUSD))}</TableCell>
        <TableCell className="text-center">
          <Badge
            variant={type === "BUY" ? "default" : "destructive"}
            className="text-xs"
          >
            {type}
          </Badge>
        </TableCell>
        <TableCell className="text-right">
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 text-muted-foreground hover:text-destructive"
            onClick={() => setDeleteId(id)}
            aria-label="Delete transaction"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </TableCell>
      </TableRow>

      <DeleteConfirmDialog
        transactionId={deleteId}
        onClose={() => setDeleteId(null)}
      />
    </>
  );
}
