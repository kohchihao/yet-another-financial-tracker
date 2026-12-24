import { Badge } from "@/components/ui/badge";
import { FlagPill } from "@/features/statements/components/FlagPill";
import type { TransactionRow } from "./useStatementTransactionsViewModel";

/** "Excluded" and the row's flags. */
export function RowFlags({ row }: { row: TransactionRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.excluded && <Badge variant="outline">Excluded</Badge>}
      {row.flags.map((f) => (
        <FlagPill key={f.flag} flag={f.flag} label={f.label} />
      ))}
    </div>
  );
}
