import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { amountClass } from "./amountClass";
import { CategoryMenu } from "./CategoryMenu";
import { RowFlags } from "./RowFlags";
import { RowMenu } from "./RowMenu";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

/** The rows on mobile. Desktop shows TransactionsTable instead. */
export function TransactionsList({ rows, categoryMenu }: Pick<TransactionsView, "rows" | "categoryMenu">) {
  return (
    <ul className="divide-y md:hidden">
      {rows.map((row) => (
        <li key={row.id} className={cn("flex gap-3 py-3", row.excluded && "text-muted-foreground")}>
          <Checkbox
            className="mt-1"
            aria-label={`Select ${row.description}`}
            checked={row.isSelected}
            onCheckedChange={row.toggleSelected}
          />
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-start justify-between gap-3">
              <span className="font-medium">{row.description}</span>
              <span className={amountClass(row)}>{row.amount}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {row.date} · <CategoryMenu menu={categoryMenu} row={row} compact /> · {row.card}
                {row.foreign && ` · ${row.foreign}`}
              </p>
              <RowMenu row={row} />
            </div>
            {(row.excluded || row.flags.length > 0) && <RowFlags row={row} />}
          </div>
        </li>
      ))}
    </ul>
  );
}
