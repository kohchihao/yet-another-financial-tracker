import type { StatementInput } from "../../features/statements/lib/schema";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/** The user's cards in display order. */
export async function userCards(ctx: QueryCtx, userId: Id<"users">) {
  const cards = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) => q.eq("userId", userId))
    .collect();
  return cards.sort((a, b) => a.sortOrder - b.sortOrder);
}

/** A card as agents see it over MCP: no ids. */
export const publicCard = ({ issuer, product, last4, label }: Doc<"cards">) => ({ issuer, product, last4, label });

/** The user's card with this issuer and last 4 digits, or the error agents get, listing the cards they can use. */
export async function findCard(ctx: QueryCtx, userId: Id<"users">, card: StatementInput["card"]) {
  const found = await ctx.db
    .query("cards")
    .withIndex("by_userId_and_issuer_and_last4", (q) =>
      q.eq("userId", userId).eq("issuer", card.issuer).eq("last4", card.last4),
    )
    .unique();
  if (found) return found;
  return {
    ok: false,
    error: "unknown_card",
    knownCards: (await userCards(ctx, userId)).map(publicCard),
  } as const;
}
