import type { LucideIcon } from "lucide-react";

interface EmptyPageProps {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: React.ReactNode;
}

/** Placeholder body for a spending page that has no content yet. */
export function EmptyPage({ icon: Icon, title, description, children }: EmptyPageProps) {
  return (
    <div className="flex flex-1 flex-col gap-4 p-4 lg:p-6">
      <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed p-8 text-center">
        <div className="flex size-10 items-center justify-center rounded-full bg-muted">
          <Icon className="size-5 text-muted-foreground" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold">{title}</h2>
          <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
        </div>
        {children}
      </div>
    </div>
  );
}
