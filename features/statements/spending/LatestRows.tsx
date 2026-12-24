import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FlagPill } from "@/features/statements/components/FlagPill";
import { TONE } from "@/features/statements/components/tone";
import { cn } from "@/lib/utils";
import type { SpendingView } from "./useSpendingViewModel";

/** The month's newest rows: a table on desktop, a list on mobile. */
export function LatestRows({ latest }: { latest: SpendingView["latest"] }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{latest.title}</h2>
        <Button variant="outline" size="sm" onClick={latest.exportCsv} disabled={!latest.canExport}>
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
            {latest.rows.map((row) => (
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
        {latest.rows.map((row) => (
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
      <p className="text-xs text-muted-foreground">{latest.footer}</p>
    </section>
  );
}
