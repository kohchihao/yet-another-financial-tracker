import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { FilterSelect } from "./FilterSelect";
import type { TransactionsView } from "./useStatementTransactionsViewModel";

export function Filters({ filters }: { filters: TransactionsView["filters"] }) {
  return (
    <div className="flex flex-wrap items-center gap-2 max-md:flex-col max-md:items-stretch">
      <Input
        aria-label="Search"
        placeholder="Search merchant or amount"
        value={filters.values.search}
        onChange={(e) => filters.setSearch(e.target.value)}
        className="md:w-64 max-md:h-10"
      />
      {/* Mobile: chips scroll sideways; contain keeps their width from stretching the page. */}
      <div className="flex gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 max-md:pb-1 max-md:[contain:inline-size]">
        <FilterSelect
          label="Month"
          value={filters.values.month}
          options={filters.monthOptions}
          onChange={filters.setMonth}
        />
        <FilterSelect
          label="Card"
          value={filters.values.cardId}
          options={filters.cardOptions}
          onChange={filters.setCard}
        />
        <FilterSelect
          label="Statement"
          value={filters.values.statementId}
          options={filters.statementOptions}
          onChange={filters.setStatement}
        />
        <FilterSelect
          label="Category"
          value={filters.values.category}
          options={filters.categoryOptions}
          onChange={filters.setCategory}
        />
        <label
          className={cn(
            "flex h-8 shrink-0 items-center gap-2 rounded-md border border-dashed px-3 text-sm max-md:h-9 max-md:rounded-full max-md:border-solid",
            filters.values.flaggedOnly && "max-md:border-foreground",
          )}
        >
          <Checkbox checked={filters.values.flaggedOnly} onCheckedChange={filters.setFlaggedOnly} />
          <span className="max-md:hidden">Flagged only</span>
          <span className="md:hidden">Flagged</span>
        </label>
        <FilterSelect
          label="Sort"
          value={filters.sort}
          options={filters.sortOptions}
          onChange={filters.setSort}
          active={false}
          className="md:hidden"
        />
      </div>
      <p className="ml-auto text-xs text-muted-foreground max-md:hidden">{filters.sortLabel}</p>
    </div>
  );
}
