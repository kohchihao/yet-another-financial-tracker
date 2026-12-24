import { deriveFlags, type FlagRow } from "../../../features/statements/lib/flags";
import type { Flag } from "../../../features/statements/lib/schema";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";

export type FlaggedRow = { row: Doc<"spendRows">; flags: Flag[] };

/** Counted as "needs a look": has a flag and isn't excluded. */
export const needsALook = ({ row, flags }: FlaggedRow) => !row.excluded && flags.length > 0;

/**
 * The user's rows, oldest first, with their flags (dismissed ones removed).
 * Flags are worked out on read, each month against all earlier rows, so this
 * always starts at the user's first row. `untilMonth` (YYYY-MM) is exclusive.
 */
export async function rowsWithFlags(ctx: QueryCtx, userId: Id<"users">, untilMonth?: string) {
  const rows = await ctx.db
    .query("spendRows")
    .withIndex("by_userId_and_txnDate", (q) =>
      untilMonth ? q.eq("userId", userId).lt("txnDate", `${untilMonth}-01`) : q.eq("userId", userId),
    )
    .collect();
  const byMonth = new Map<string, Doc<"spendRows">[]>();
  for (const row of rows) {
    const month = row.txnDate.slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, []);
    byMonth.get(month)!.push(row);
  }
  const history: FlagRow[] = [];
  const flagged: FlaggedRow[] = [];
  for (const batch of byMonth.values()) {
    const flags = deriveFlags(batch, history);
    batch.forEach((row, i) =>
      flagged.push({ row, flags: flags[i].filter((f) => !row.dismissedFlags.includes(f)) }),
    );
    history.push(...batch);
  }
  return flagged;
}
