import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { amountClass } from "./amountClass";
import { CategoryMenu } from "./CategoryMenu";
import { RowFlags } from "./RowFlags";
import { RowMenu } from "./RowMenu";
import type { SortKey } from "./useTransactionFilters";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

type Props = Pick<TransactionsView, "rows" | "selection" | "sorting" | "categoryMenu">;

/** The rows on desktop. Mobile shows TransactionsList instead. */
export function TransactionsTable({ rows, selection, sorting, categoryMenu }: Props) {
  return (
    <div className="hidden overflow-hidden rounded-lg border md:block">
      <Table>
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead className="w-8">
              <Checkbox
                aria-label="Select all rows on this page"
                checked={selection.allSelected}
                onCheckedChange={selection.toggleAll}
              />
            </TableHead>
            <SortHead sorting={sorting} sortKey="date" label="Txn date" />
            <TableHead>Posted</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Card</TableHead>
            <SortHead sorting={sorting} sortKey="amount" label="Amount" className="text-right" />
            <TableHead>Flag</TableHead>
            <TableHead className="w-8">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              data-state={row.isSelected ? "selected" : undefined}
              className={cn(row.excluded && "text-muted-foreground")}
            >
              <TableCell>
                <Checkbox
                  aria-label={`Select ${row.description}`}
                  checked={row.isSelected}
                  onCheckedChange={row.toggleSelected}
                />
              </TableCell>
              <TableCell>{row.date}</TableCell>
              <TableCell className="text-muted-foreground">{row.posted}</TableCell>
              <TableCell className="max-w-72 truncate" title={row.description}>
                {row.description}
                {row.foreign && <span className="text-muted-foreground"> · {row.foreign}</span>}
              </TableCell>
              <TableCell>
                <CategoryMenu menu={categoryMenu} row={row} />
              </TableCell>
              <TableCell className="text-muted-foreground">{row.type}</TableCell>
              <TableCell className="text-muted-foreground">{row.card}</TableCell>
              <TableCell className={amountClass(row)}>{row.amount}</TableCell>
              <TableCell>
                <RowFlags row={row} />
              </TableCell>
              <TableCell>
                <RowMenu row={row} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function SortHead({
  sorting,
  sortKey,
  label,
  className,
}: {
  sorting: TransactionsView["sorting"];
  sortKey: SortKey;
  label: string;
  className?: string;
}) {
  const direction = sorting.direction(sortKey);
  const Icon = direction === "asc" ? ArrowUp : direction === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <TableHead
      className={className}
      aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
    >
      <button type="button" onClick={() => sorting.toggle(sortKey)} className="inline-flex items-center gap-1">
        {label}
        <Icon className={cn("size-3.5", !direction && "text-muted-foreground/60")} />
      </button>
    </TableHead>
  );
}
