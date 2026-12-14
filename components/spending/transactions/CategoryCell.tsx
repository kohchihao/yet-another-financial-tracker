"use client";

import { useMutation } from "convex/react";
import { Check, ChevronDown } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";
import { CategoryChip } from "../CategoryChip";

interface CategoryCellProps {
  row: Doc<"spendingTransactions">;
  categories: Doc<"categories">[];
  categoryName: string | null;
  color?: string;
}

/** Short merchant name for "Use for all …". */
export function merchantLabel(merchantKey: string): string {
  return merchantKey.length > 28 ? `${merchantKey.slice(0, 27)}…` : merchantKey;
}

/**
 * The category control. Desktop: a menu. Phone: a bottom drawer. Both have
 * "Use for all [merchant]", on by default, which saves a rule.
 */
export function CategoryCell({ row, categories, categoryName, color }: CategoryCellProps) {
  const isMobile = useIsMobile();
  const [useForAll, setUseForAll] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const setCategory = useMutation(api.spending.transactions.setCategory);

  async function choose(categoryId: Id<"categories">) {
    setDrawerOpen(false);
    if (categoryId === row.categoryId && row.categorySource === "user") return;
    try {
      const { otherRowsChanged } = await setCategory({ id: row._id, categoryId, rememberForMerchant: useForAll });
      if (otherRowsChanged > 0) {
        toast.success(`Also set on ${otherRowsChanged} other ${otherRowsChanged === 1 ? "row" : "rows"} of ${merchantLabel(row.merchantKey)}.`);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not set the category.");
    }
  }

  const agentGuess = row.categorySource === "agent";
  const trigger = (
    <>
      <CategoryChip name={categoryName} color={color} className={cn(agentGuess && "border-dashed")} />
      {agentGuess && <span className="text-[10px] text-muted-foreground">agent</span>}
      <ChevronDown className="size-3 text-muted-foreground" />
    </>
  );

  if (isMobile) {
    return (
      <>
        <button
          type="button"
          className="inline-flex max-w-full items-center gap-1"
          onClick={() => setDrawerOpen(true)}
          aria-label={`Category: ${categoryName ?? "none"}. Change`}
        >
          {trigger}
        </button>
        <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>Category</DrawerTitle>
              <DrawerDescription className="truncate">{row.description}</DrawerDescription>
            </DrawerHeader>
            <label className="flex items-center gap-2 border-b px-4 pb-3 text-sm">
              <Checkbox checked={useForAll} onCheckedChange={(checked) => setUseForAll(checked === true)} />
              Use for all {merchantLabel(row.merchantKey)}
            </label>
            <ul className="overflow-y-auto px-2 py-2">
              {categories.map((category) => (
                <li key={category._id}>
                  <button
                    type="button"
                    onClick={() => choose(category._id)}
                    className="flex w-full items-center justify-between rounded-md px-2 py-3 text-left text-sm hover:bg-muted"
                  >
                    {category.name}
                    {category._id === row.categoryId && <Check className="size-4" />}
                  </button>
                </li>
              ))}
            </ul>
          </DrawerContent>
        </Drawer>
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="inline-flex max-w-full items-center gap-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={`Category: ${categoryName ?? "none"}. Change`}
      >
        {trigger}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80 w-60">
        <DropdownMenuCheckboxItem checked={useForAll} onCheckedChange={setUseForAll} closeOnClick={false}>
          <span className="truncate">Use for all {merchantLabel(row.merchantKey)}</span>
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Category</DropdownMenuLabel>
          {categories.map((category) => (
            <DropdownMenuItem key={category._id} onClick={() => choose(category._id)}>
              <span className="flex-1 truncate">{category.name}</span>
              {category._id === row.categoryId && <Check className="size-4" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
