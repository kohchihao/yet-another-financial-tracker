"use client";

import { Flag, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { activeFilterCount, type TransactionFilterState } from "@/lib/spending/filters";
import { sourceLabel } from "@/lib/spending/format";
import { currentMonthSgt, monthLabel, pickerMonths } from "@/lib/spending/month";
import { cn } from "@/lib/utils";
import type { SpendingLookups } from "../useSpendingLookups";

const ALL = "all";

interface TransactionFiltersProps {
  filters: TransactionFilterState;
  onChange: (next: TransactionFilterState) => void;
  lookups: SpendingLookups;
}

function FilterSelect({
  label,
  value,
  items,
  onChange,
  className,
}: {
  label: string;
  value: string | undefined;
  items: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
  className?: string;
}) {
  return (
    <Select items={items} value={value ?? ALL} onValueChange={(next) => onChange(next === ALL || next === null ? undefined : String(next))}>
      <SelectTrigger aria-label={label} className={cn("w-full md:w-44", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Search, month, card, category and "Flagged only". State lives in the URL. On phones the selects open in a drawer. */
export function TransactionFilters({ filters, onChange, lookups }: TransactionFiltersProps) {
  const [search, setSearch] = useState(filters.q ?? "");
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Push the search text to the URL after a short pause.
  useEffect(() => {
    const text = search.trim();
    if (text === (filters.q ?? "")) return;
    const timer = setTimeout(() => onChange({ ...filters, q: text || undefined }), 300);
    return () => clearTimeout(timer);
  }, [search, filters, onChange]);

  const monthItems = [{ value: ALL, label: "All months" }, ...pickerMonths(currentMonthSgt()).map((m) => ({ value: m, label: monthLabel(m) }))];
  const cardItems = [{ value: ALL, label: "All cards" }, ...lookups.sources.map((s) => ({ value: s._id as string, label: sourceLabel(s) }))];
  const categoryItems = [
    { value: ALL, label: "All categories" },
    { value: "none", label: "No category" },
    ...lookups.categories.map((c) => ({ value: c._id as string, label: c.name })),
  ];
  const count = activeFilterCount({ ...filters, q: undefined });

  const selects = (
    <>
      <FilterSelect label="Month" value={filters.month} items={monthItems} onChange={(month) => onChange({ ...filters, month })} />
      <FilterSelect label="Card" value={filters.card} items={cardItems} onChange={(card) => onChange({ ...filters, card })} />
      <FilterSelect
        label="Category"
        value={filters.category}
        items={categoryItems}
        onChange={(category) => onChange({ ...filters, category })}
      />
      <Toggle
        variant="outline"
        pressed={filters.flagged}
        onPressedChange={(flagged) => onChange({ ...filters, flagged })}
        className="justify-start md:justify-center"
      >
        <Flag /> Flagged only
      </Toggle>
    </>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1 md:max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search descriptions"
          aria-label="Search descriptions"
          className="pl-8"
        />
      </div>
      <div className="hidden flex-wrap items-center gap-2 md:flex">{selects}</div>
      <Button variant="outline" className="md:hidden" onClick={() => setDrawerOpen(true)}>
        <SlidersHorizontal /> Filters{count > 0 && ` (${count})`}
      </Button>
      {count > 0 && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setSearch("");
            onChange({ flagged: false });
          }}
        >
          <X /> Clear
        </Button>
      )}
      <Drawer open={drawerOpen} onOpenChange={setDrawerOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>Filters</DrawerTitle>
          </DrawerHeader>
          <div className="flex flex-col gap-3 px-4">{selects}</div>
          <DrawerFooter>
            <Button onClick={() => setDrawerOpen(false)}>Done</Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
