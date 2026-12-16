import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The user's cards in display order. */
export async function userCards(ctx: QueryCtx, userId: Id<"users">) {
  const cards = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) => q.eq("userId", userId))
    .collect();
  return cards.sort((a, b) => a.sortOrder - b.sortOrder);
}
