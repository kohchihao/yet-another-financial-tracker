"use client";

import type { RowSelectionState } from "@tanstack/react-table";
import { Checkbox } from "@/components/ui/checkbox";
import { rowTags, sourceLabel } from "@/lib/spending/format";
import { dayLabel } from "@/lib/spending/month";
import { Money } from "../Money";
import type { SpendingLookups } from "../useSpendingLookups";
import { CategoryCell } from "./CategoryCell";
import type { SpendingRow } from "./columns";
import { FlagPills } from "./FlagPills";
import { RowActions } from "./RowActions";

interface TransactionCardListProps {
  rows: SpendingRow[];
  lookups: SpendingLookups;
  selection: RowSelectionState;
  onSelectionChange: (selection: RowSelectionState) => void;
}

/** Phone layout: one card per row (description, category, amount, flags). */
export function TransactionCardList({ rows, lookups, selection, onSelectionChange }: TransactionCardListProps) {
  return (
    <ul className="divide-y rounded-xl border">
      {rows.map((row) => (
        <li key={row._id} className="flex gap-3 p-3" data-state={selection[row._id] ? "selected" : undefined}>
          <Checkbox
            className="mt-1"
            aria-label={`Select ${row.description}`}
            checked={selection[row._id] === true}
            onCheckedChange={(checked) => {
              const next = { ...selection };
              if (checked === true) next[row._id] = true;
              else delete next[row._id];
              onSelectionChange(next);
            }}
          />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-medium">{row.description}</p>
              <Money
                cents={row.amountCents}
                className={row.excluded ? "shrink-0 text-sm text-muted-foreground line-through" : "shrink-0 text-sm font-medium"}
              />
            </div>
            <p className="truncate text-xs text-muted-foreground">
              {[dayLabel(row.txnDate), sourceLabel(lookups.sourceById.get(row.sourceId)), ...rowTags(row)].join(" · ")}
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              <CategoryCell
                row={row}
                categories={lookups.categories}
                categoryName={row.categoryId ? (lookups.categoryNames.get(row.categoryId) ?? "Unknown") : null}
              />
              <FlagPills row={row} />
            </div>
            {row.notes && <p className="text-xs text-muted-foreground">{row.notes}</p>}
          </div>
          <RowActions row={row} />
        </li>
      ))}
    </ul>
  );
}
