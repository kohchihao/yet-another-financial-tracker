import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TransactionRow } from "./useStatementTransactionsViewModel";

// Non-modal: no scroll lock, so opening a row's menu doesn't shift the page.
export function RowMenu({ row }: { row: TransactionRow }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`Actions for ${row.description}`}
        render={<Button variant="ghost" size="icon-sm" className="text-muted-foreground" />}
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {row.canExclude ? (
          <DropdownMenuItem onClick={row.toggleExcluded}>
            {row.excluded ? "Include in totals" : "Exclude from totals"}
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem disabled>Payments and refunds are never in totals</DropdownMenuItem>
        )}
        {row.flags.map((f) => (
          <DropdownMenuItem key={f.flag} onClick={f.dismiss}>
            Dismiss “{f.label}” flag
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
