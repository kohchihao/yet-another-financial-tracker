import { TriangleAlert } from "lucide-react";
import type { Doc } from "@/convex/_generated/dataModel";
import { FLAG_LABELS } from "@/lib/spending/format";

/** Amber pills for warnings, with an icon and a label (never color alone). */
export function FlagPills({ row }: { row: Pick<Doc<"spendingTransactions">, "flags" | "categorySource" | "excluded"> }) {
  const flags = row.flags.filter((flag) => flag !== "uncategorised");
  return (
    <span className="inline-flex flex-wrap gap-1">
      {flags.map((flag) => (
        <span
          key={flag}
          className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-300"
        >
          <TriangleAlert aria-hidden className="size-3" />
          {FLAG_LABELS[flag] ?? flag}
        </span>
      ))}
      {row.excluded && (
        <span className="inline-flex items-center rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          Excluded
        </span>
      )}
    </span>
  );
}
