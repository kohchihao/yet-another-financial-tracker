import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { TransactionRow, TransactionsView } from "./useStatementTransactionsViewModel";

/** The row's category; opens a menu to change it, for this row or for every row of its merchant. */
export function CategoryMenu({
  menu,
  row,
  compact,
}: {
  menu: TransactionsView["categoryMenu"];
  row: TransactionRow;
  compact?: boolean;
}) {
  return (
    <DropdownMenu modal={false} onOpenChange={row.onCategoryMenu}>
      <DropdownMenuTrigger
        aria-label={`Category for ${row.description}: ${row.category}`}
        render={
          compact ? (
            <button
              type="button"
              className="inline-flex items-center gap-0.5 underline decoration-dotted underline-offset-2"
            />
          ) : (
            <Button variant="outline" size="xs" />
          )
        }
      >
        {row.category}
        <ChevronDown className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72">
        <DropdownMenuCheckboxItem checked={menu.applyToMerchant} onCheckedChange={menu.setApplyToMerchant}>
          <span>
            Apply to every <span className="font-medium">{row.merchant}</span> row and future imports
          </span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {menu.categories.map((category) => (
          <DropdownMenuItem key={category} onClick={() => row.chooseCategory(category)}>
            {category}
            {category === row.category && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
