"use client";

import { useQuery } from "convex/react";
import { Check, Minus, X } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import { sourceLabel } from "@/lib/spending/format";
import { monthLabel, monthRange, shortMonthLabel } from "@/lib/spending/month";
import { cn } from "@/lib/utils";

const MONTHS = 12;

const STATUS = {
  imported: { icon: Check, label: "Imported", className: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300" },
  missing: { icon: X, label: "Missing", className: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300" },
  before_start: { icon: Minus, label: "Before the card started", className: "text-muted-foreground" },
} as const;

/** On a narrow screen, open the grid at the newest months, which are the ones to act on. */
function scrollToNewest(el: HTMLDivElement | null) {
  if (el) el.scrollLeft = el.scrollWidth;
}

/** Source × statement month: imported, missing, or before the source started. */
export function CoverageGrid({ latestMonth }: { latestMonth: string }) {
  const { fromMonth, toMonth } = monthRange(latestMonth, MONTHS);
  const coverage = useQuery(api.spending.statements.coverage, { fromMonth, toMonth });

  if (coverage === undefined) return <Skeleton className="h-48 w-full rounded-xl" />;
  if (coverage.sources.length === 0) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No cards or accounts yet.</p>;
  }

  const missing = coverage.sources.reduce((n, s) => n + s.cells.filter((c) => c.status === "missing").length, 0);

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Statement months from {monthLabel(fromMonth)} to {monthLabel(toMonth)}.{" "}
        {missing === 0 ? "Nothing is missing." : `${missing} missing. An agent run fills them from the PDFs.`}
      </p>
      <div ref={scrollToNewest} className="relative overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <caption className="sr-only">Statement coverage by card and month</caption>
          <thead>
            <tr className="border-b">
              <th scope="col" className="sticky left-0 bg-background px-3 py-2 text-left font-medium">
                Card or account
              </th>
              {coverage.months.map((month) => (
                <th key={month} scope="col" className="px-1 py-2 text-center text-xs font-medium text-muted-foreground">
                  {shortMonthLabel(month)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {coverage.sources.map((source) => {
              const name = sourceLabel(source);
              return (
                <tr key={source.sourceId} className="border-b last:border-0">
                  <th scope="row" className="sticky left-0 whitespace-nowrap bg-background px-3 py-2 text-left font-normal">
                    {name}
                    {source.archived && <span className="ml-1 text-xs text-muted-foreground">(archived)</span>}
                  </th>
                  {source.cells.map((cell) => {
                    const status = STATUS[cell.status];
                    const Icon = status.icon;
                    const detail =
                      cell.status === "imported"
                        ? `${status.label}: ${cell.rowCount} rows (${cell.origin === "backfill" ? "from the sheet" : cell.origin === "mcp" ? "by an agent" : "by hand"})`
                        : status.label;
                    return (
                      <td key={cell.month} className="p-1 text-center">
                        <span
                          title={`${name}, ${monthLabel(cell.month)}: ${detail}`}
                          className={cn("mx-auto flex size-8 items-center justify-center rounded-md", status.className)}
                        >
                          <Icon className="size-4" aria-hidden />
                          <span className="sr-only">{`${monthLabel(cell.month)}: ${detail}`}</span>
                        </span>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-wrap gap-4 text-xs text-muted-foreground" aria-label="Legend">
        {Object.values(STATUS).map(({ icon: Icon, label, className }) => (
          <li key={label} className="flex items-center gap-1.5">
            <span className={cn("flex size-5 items-center justify-center rounded", className)}>
              <Icon className="size-3" aria-hidden />
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
