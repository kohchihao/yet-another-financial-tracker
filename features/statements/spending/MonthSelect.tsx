import type { SpendingView } from "./useSpendingViewModel";

export function MonthSelect({ month }: { month: SpendingView["month"] }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground max-md:w-full">
      <span className="max-md:sr-only">Month</span>
      <select
        aria-label="Month"
        value={month.value}
        onChange={(e) => month.set(e.target.value)}
        className="h-9 rounded-md border bg-transparent px-2 text-sm text-foreground max-md:w-full"
      >
        {month.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
