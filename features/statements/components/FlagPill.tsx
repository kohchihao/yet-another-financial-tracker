import { cn } from "@/lib/utils";
import type { Flag } from "@/features/statements/lib/schema";

const TONE: Record<Flag, string> = {
  price_up: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  new_merchant: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  fx_fee: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  possible_duplicate: "bg-muted text-foreground",
};

export function FlagPill({ flag, label }: { flag: Flag; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[flag],
      )}
    >
      {label}
    </span>
  );
}
