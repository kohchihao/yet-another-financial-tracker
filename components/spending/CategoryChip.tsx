import { cn } from "@/lib/utils";

interface CategoryChipProps {
  name: string | null;
  /** CSS color for the dot. Omit for a neutral dot. */
  color?: string;
  className?: string;
}

/** A category name with a color dot. The name always shows, so color is never the only cue. */
export function CategoryChip({ name, color, className }: CategoryChipProps) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs",
        name === null && "border-dashed text-muted-foreground",
        className,
      )}
    >
      <span
        aria-hidden
        className="size-2 shrink-0 rounded-full"
        style={{ background: color ?? "var(--spend-other)" }}
      />
      <span className="truncate">{name ?? "No category"}</span>
    </span>
  );
}
