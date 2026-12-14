"use client";

import { useMutation } from "convex/react";
import { ChevronDown, CircleCheck, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";

const BULK_MAX = 100;

interface BulkActionsBarProps {
  ids: Id<"spendingTransactions">[];
  categories: Doc<"categories">[];
  onDone: () => void;
}

/** Shown while rows are selected: set a category or mark them OK, up to 100 at a time. */
export function BulkActionsBar({ ids, categories, onDone }: BulkActionsBarProps) {
  const [useForAll, setUseForAll] = useState(true);
  const bulkSetCategory = useMutation(api.spending.transactions.bulkSetCategory);
  const bulkMarkReviewed = useMutation(api.spending.transactions.bulkMarkReviewed);
  if (ids.length === 0) return null;
  const tooMany = ids.length > BULK_MAX;

  async function run(action: () => Promise<string>) {
    try {
      toast.success(await action());
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not update the rows.");
    }
  }

  return (
    <div
      role="toolbar"
      aria-label="Selected rows"
      className="sticky bottom-3 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-background/95 p-2 shadow-lg backdrop-blur"
    >
      <span className="px-2 text-sm font-medium">
        {ids.length} selected{tooMany && ` (max ${BULK_MAX})`}
      </span>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={tooMany} />}>
          Set category <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 w-60">
          <DropdownMenuCheckboxItem checked={useForAll} onCheckedChange={setUseForAll} closeOnClick={false}>
            Use for all rows of these merchants
          </DropdownMenuCheckboxItem>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>Category</DropdownMenuLabel>
            {categories.map((category) => (
              <DropdownMenuItem
                key={category._id}
                onClick={() =>
                  run(async () => {
                    const result = await bulkSetCategory({ ids, categoryId: category._id, rememberForMerchant: useForAll });
                    const others = result.otherRowsChanged > 0 ? ` and ${result.otherRowsChanged} other rows` : "";
                    return `Set ${category.name} on ${result.updated} rows${others}.`;
                  })
                }
              >
                {category.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant="outline"
        size="sm"
        disabled={tooMany}
        onClick={() =>
          run(async () => {
            const { updated } = await bulkMarkReviewed({ ids });
            return `Marked ${updated} rows OK.`;
          })
        }
      >
        <CircleCheck /> Mark OK
      </Button>
      <Button variant="ghost" size="sm" onClick={onDone} className="ml-auto">
        <X /> Clear
      </Button>
    </div>
  );
}
