import { TONE } from "@/features/statements/components/tone";
import { cn } from "@/lib/utils";
import type { TransactionRow } from "./useStatementTransactionsViewModel";

/** Amounts are struck through when excluded, red for fees and interest. */
export const amountClass = (row: TransactionRow) =>
  cn('text-right tabular-nums whitespace-nowrap', row.excluded ? 'line-through' : row.isFee && TONE.bad);
