"use client";

import { ChevronLeft, ChevronRight, Inbox } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { addMonths } from "@/convex/lib/spending/dates";
import { monthLabel, pickerMonths } from "@/lib/spending/month";
import { cn } from "@/lib/utils";
import { PrivacyToggle } from "../PrivacyToggle";

interface SpendingHeaderProps {
  month: string;
  /** The newest month the picker offers (the current month). */
  latestMonth: string;
  /** Extra actions, e.g. Add expense. */
  children?: React.ReactNode;
}

/** Month picker (?month=YYYY-MM), privacy toggle and page actions. */
export function SpendingHeader({ month, latestMonth, children }: SpendingHeaderProps) {
  const router = useRouter();
  const months = pickerMonths(latestMonth);
  if (!months.includes(month)) months.push(month);
  const go = (next: string) => router.push(`/dashboard/spending?month=${next}`);
  const items = months.map((m) => ({ value: m, label: monthLabel(m) }));

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon" aria-label="Previous month" onClick={() => go(addMonths(month, -1))}>
          <ChevronLeft />
        </Button>
        <Select items={items} value={month} onValueChange={(value) => value && go(value as string)}>
          <SelectTrigger aria-label="Month" className="w-36">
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
        <Button
          variant="outline"
          size="icon"
          aria-label="Next month"
          disabled={month >= latestMonth}
          onClick={() => go(addMonths(month, 1))}
        >
          <ChevronRight />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <PrivacyToggle />
        <a href="/dashboard/spending/import" className={cn(buttonVariants({ variant: "outline" }))}>
          <Inbox />
          Import
        </a>
        {children}
      </div>
    </div>
  );
}
