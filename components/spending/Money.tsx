"use client";

import { formatSgd } from "@/convex/lib/spending/money";
import { usePrivacy } from "@/context/PrivacyContext";
import { cn } from "@/lib/utils";

interface MoneyProps {
  /** Integer SGD cents. Positive is money out. */
  cents: number;
  /**
   * "spend": money out shows as a plain amount, money in (negative cents)
   * shows in emerald with a minus sign. "plain": no color.
   */
  variant?: "spend" | "plain";
  className?: string;
}

/**
 * One place to show an SGD amount. Privacy mode (the eye toggle) hides the
 * digits on every page that uses it.
 */
export function Money({ cents, variant = "spend", className }: MoneyProps) {
  const { isPrivate } = usePrivacy();
  const moneyIn = variant === "spend" && cents < 0;

  return (
    <span
      className={cn(
        "tabular-nums",
        moneyIn && !isPrivate && "text-emerald-600 dark:text-emerald-400",
        className,
      )}
    >
      {isPrivate ? "S$****" : formatSgd(cents)}
    </span>
  );
}
