"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Checkbox } from "@/components/ui/checkbox";
import type { Doc } from "@/convex/_generated/dataModel";
import { rowTags, sourceLabel } from "@/lib/spending/format";
import { dayLabel } from "@/lib/spending/month";
import { Money } from "../Money";
import type { SpendingLookups } from "../useSpendingLookups";
import { CategoryCell } from "./CategoryCell";
import { FlagPills } from "./FlagPills";
import { RowActions } from "./RowActions";

export type SpendingRow = Doc<"spendingTransactions">;

export function spendingColumns(lookups: SpendingLookups): ColumnDef<SpendingRow>[] {
  return [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          aria-label="Select all rows on this page"
          checked={table.getIsAllRowsSelected()}
          indeterminate={table.getIsSomeRowsSelected()}
          onCheckedChange={(checked) => table.toggleAllRowsSelected(checked === true)}
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          aria-label={`Select ${row.original.description}`}
          checked={row.getIsSelected()}
          onCheckedChange={(checked) => row.toggleSelected(checked === true)}
        />
      ),
      size: 32,
    },
    {
      id: "txnDate",
      header: "Date",
      cell: ({ row }) => <span className="tabular-nums">{dayLabel(row.original.txnDate)}</span>,
      size: 64,
    },
    {
      id: "postDate",
      header: "Posted",
      cell: ({ row }) => (
        <span className="text-muted-foreground tabular-nums">
          {row.original.postDate ? dayLabel(row.original.postDate) : "—"}
        </span>
      ),
      size: 64,
    },
    {
      id: "description",
      header: "Description",
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="truncate font-medium" title={row.original.description}>
            {row.original.description}
          </p>
          {(() => {
            const parts = [
              ...rowTags(row.original),
              row.original.foreignCurrency
                ? `${row.original.foreignCurrency} ${row.original.foreignAmount?.toFixed(2) ?? ""}`.trim()
                : null,
              row.original.notes ?? null,
            ].filter(Boolean);
            return parts.length > 0 ? <p className="truncate text-xs text-muted-foreground">{parts.join(" · ")}</p> : null;
          })()}
        </div>
      ),
    },
    {
      id: "category",
      header: "Category",
      cell: ({ row }) => (
        <CategoryCell
          row={row.original}
          categories={lookups.categories}
          categoryName={row.original.categoryId ? (lookups.categoryNames.get(row.original.categoryId) ?? "Unknown") : null}
        />
      ),
      size: 180,
    },
    {
      id: "card",
      header: "Card",
      cell: ({ row }) => {
        const source = lookups.sourceById.get(row.original.sourceId);
        return (
          <span className="flex min-w-0 text-muted-foreground" title={sourceLabel(source)}>
            <span className="truncate">{source?.name ?? "Unknown card"}</span>
            {source?.last4 && <span className="shrink-0 whitespace-pre tabular-nums">{` •• ${source.last4}`}</span>}
          </span>
        );
      },
      size: 190,
    },
    {
      id: "amount",
      header: () => <span className="block text-right">Amount</span>,
      cell: ({ row }) => (
        <Money
          cents={row.original.amountCents}
          className={
            row.original.excluded ? "block text-right text-muted-foreground line-through" : "block text-right font-medium"
          }
        />
      ),
      size: 100,
    },
    {
      id: "flags",
      header: "Flags",
      cell: ({ row }) => <FlagPills row={row.original} />,
      size: 150,
    },
    {
      id: "actions",
      header: () => <span className="sr-only">Actions</span>,
      cell: ({ row }) => <RowActions row={row.original} />,
      size: 44,
    },
  ];
}
