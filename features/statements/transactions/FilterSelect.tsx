import { cn } from "@/lib/utils";

/** A native select, drawn as a rounded chip on mobile. */
export function FilterSelect<T extends string>({
  label,
  value,
  options,
  onChange,
  active = value !== "",
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  /** Filled chip on mobile: a filter is set. */
  active?: boolean;
  className?: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value as T)}
      className={cn(
        "h-8 shrink-0 rounded-md border bg-transparent px-2 text-sm text-foreground max-md:h-9 max-md:rounded-full max-md:px-3",
        active && "max-md:border-foreground max-md:bg-foreground max-md:text-background",
        className,
      )}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} className="bg-background text-foreground">
          {option.label}
        </option>
      ))}
    </select>
  );
}
