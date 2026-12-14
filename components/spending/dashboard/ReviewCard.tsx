"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface ReviewCardProps {
  review: { count: number; capped: boolean } | undefined;
  /** Opens the review list (the review dialog). Without one, a link to the flagged rows. */
  action?: React.ReactNode;
}

/** "N rows need review", over all months. */
export function ReviewCard({ review, action }: ReviewCardProps) {
  if (!review) return <Skeleton className="h-[88px] rounded-xl" />;
  const { count, capped } = review;
  const done = count === 0;
  return (
    <Card size="sm">
      <CardContent className="flex items-center gap-3">
        {done ? (
          <CircleCheck aria-hidden className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <CircleAlert aria-hidden className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {done ? "Nothing to review" : `${count}${capped ? "+" : ""} ${count === 1 ? "row needs" : "rows need"} review`}
          </p>
          <p className="text-xs text-muted-foreground">
            {done ? "All imported rows are checked." : "New merchants, agent categories and other flags."}
          </p>
        </div>
        {!done &&
          (action ?? (
            <a
              href="/dashboard/spending/transactions?flagged=1"
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              Review
            </a>
          ))}
      </CardContent>
    </Card>
  );
}
