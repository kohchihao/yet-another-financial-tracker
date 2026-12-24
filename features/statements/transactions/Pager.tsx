import { Button } from "@/components/ui/button";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

export function Pager({ pager: p }: { pager: TransactionsView["pager"] }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">{p.label}</p>
      <div className="flex items-center gap-2 text-sm">
        <Button variant="outline" size="sm" onClick={p.previous} disabled={!p.canPrevious}>
          Previous
        </Button>
        <span>{p.page}</span>
        <Button variant="outline" size="sm" onClick={p.next} disabled={!p.canNext}>
          Next
        </Button>
      </div>
    </div>
  );
}
