import { getAuthUserId } from "@convex-dev/auth/server";
import { ConvexError, v } from "convex/values";
import { statementSchema } from "../lib/statements/schema";
import type { Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { userCards } from "./lib/cards";

// Settings > Cards. Only the signed-in owner adds and edits cards; there is no
// delete (statements point at cards). Agents read them via list_cards.
// Bad input comes back as { ok: false, error } for the form to show; a missing
// session or someone else's card throws.

async function requireUser(ctx: QueryCtx | MutationCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw new ConvexError("Unauthenticated");
  return userId;
}

const invalid = (error: string) => ({ ok: false, error }) as const;

/** Trimmed text, or null when empty or over 40 characters. */
function text(value: string) {
  const trimmed = value.trim();
  return trimmed.length === 0 || trimmed.length > 40 ? null : trimmed;
}

async function ownCard(ctx: MutationCtx, id: Id<"cards">) {
  const userId = await requireUser(ctx);
  const card = await ctx.db.get(id);
  if (!card || card.userId !== userId) throw new ConvexError("Card not found.");
  return card;
}

export const listCards = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return (await userCards(ctx, userId)).map(({ _id, issuer, product, last4, label }) => ({
      _id,
      issuer,
      product,
      last4,
      label,
    }));
  },
});

export const addCard = mutation({
  args: { issuer: v.string(), product: v.string(), last4: v.string(), label: v.string() },
  handler: async (ctx, args) => {
    const userId = await requireUser(ctx);
    const issuer = text(args.issuer);
    const product = text(args.product);
    const label = text(args.label);
    if (!issuer) return invalid("Issuer must be 1–40 characters.");
    if (!statementSchema.shape.card.safeParse({ issuer, last4: args.last4.trim() }).success) {
      return invalid("Last 4 digits must be exactly 4 digits.");
    }
    if (!product) return invalid("Product must be 1–40 characters.");
    if (!label) return invalid("Label must be 1–40 characters.");
    const last4 = args.last4.trim();
    const existing = await ctx.db
      .query("cards")
      .withIndex("by_userId_and_issuer_and_last4", (q) =>
        q.eq("userId", userId).eq("issuer", issuer).eq("last4", last4),
      )
      .unique();
    if (existing) return invalid(`You already have a ${issuer} card ending ${last4}.`);
    const cards = await userCards(ctx, userId);
    const sortOrder = cards.length === 0 ? 0 : cards[cards.length - 1].sortOrder + 1;
    const id = await ctx.db.insert("cards", { userId, issuer, product, last4, label, sortOrder });
    return { ok: true, id } as const;
  },
});

export const renameCard = mutation({
  args: { id: v.id("cards"), label: v.string() },
  handler: async (ctx, { id, label }) => {
    await ownCard(ctx, id);
    const trimmed = text(label);
    if (!trimmed) return invalid("Label must be 1–40 characters.");
    await ctx.db.patch(id, { label: trimmed });
    return { ok: true } as const;
  },
});

/** Moves the card one place up or down, renumbering the order 0..n-1. */
export const moveCard = mutation({
  args: { id: v.id("cards"), direction: v.union(v.literal("up"), v.literal("down")) },
  handler: async (ctx, { id, direction }) => {
    const card = await ownCard(ctx, id);
    const cards = await userCards(ctx, card.userId);
    const from = cards.findIndex((c) => c._id === id);
    const to = direction === "up" ? from - 1 : from + 1;
    if (to < 0 || to >= cards.length) return null;
    [cards[from], cards[to]] = [cards[to], cards[from]];
    for (const [sortOrder, c] of cards.entries()) {
      if (c.sortOrder !== sortOrder) await ctx.db.patch(c._id, { sortOrder });
    }
    return null;
  },
});
