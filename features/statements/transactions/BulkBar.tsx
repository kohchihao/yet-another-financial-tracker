import { Button } from "@/components/ui/button";
import { FilterSelect } from "./FilterSelect";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

/** Actions for the ticked rows. */
export function BulkBar({ bulk }: { bulk: TransactionsView["bulk"] }) {
  return (
    <div
      role="region"
      aria-label="Bulk actions"
      className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-sm"
    >
      <span className="font-medium">{bulk.label}</span>
      <FilterSelect
        label="Category for selected rows"
        value={bulk.category}
        options={bulk.categoryOptions}
        onChange={bulk.setCategory}
        active={false}
      />
      <Button size="sm" onClick={bulk.apply} disabled={!bulk.canApply}>
        {bulk.applying ? "Applying…" : "Apply"}
      </Button>
      <Button size="sm" variant="ghost" onClick={bulk.clear} disabled={bulk.applying}>
        Clear
      </Button>
    </div>
  );
}
