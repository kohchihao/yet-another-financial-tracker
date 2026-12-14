"use client";

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type RowSelectionState,
} from "@tanstack/react-table";
import { useMemo } from "react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { SpendingLookups } from "../useSpendingLookups";
import { spendingColumns, type SpendingRow } from "./columns";

interface SpendingTableProps {
  rows: SpendingRow[];
  lookups: SpendingLookups;
  selection: RowSelectionState;
  onSelectionChange: (selection: RowSelectionState) => void;
}

/** Desktop table. Rows come from usePaginatedQuery, so pagination is manual ("Load more"). */
export function SpendingTable({ rows, lookups, selection, onSelectionChange }: SpendingTableProps) {
  const columns = useMemo(() => spendingColumns(lookups), [lookups]);
  // TanStack Table returns functions that React Compiler must not memoize.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: rows,
    columns,
    getRowId: (row) => row._id,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    state: { rowSelection: selection },
    onRowSelectionChange: (updater) =>
      onSelectionChange(typeof updater === "function" ? updater(selection) : updater),
  });

  return (
    <div className="overflow-hidden rounded-xl border">
      <Table className="table-fixed">
        <colgroup>
          {table.getVisibleLeafColumns().map((column) => (
            <col key={column.id} style={column.id === "description" ? undefined : { width: column.getSize() }} />
          ))}
        </colgroup>
        <TableHeader>
          {table.getHeaderGroups().map((group) => (
            <TableRow key={group.id}>
              {group.headers.map((header) => (
                <TableHead key={header.id}>
                  {header.isPlaceholder ? null : flexRender(header.column.columnDef.header, header.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => (
            <TableRow key={row.id} data-state={row.getIsSelected() ? "selected" : undefined}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id} className="overflow-hidden">
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
