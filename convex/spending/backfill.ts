import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import {
  findCategoryByName,
  findSourceByName,
  insertCategory,
  insertSource,
  type SourceInput,
} from "../lib/spending/catalog";
import { categoryKind } from "./validators";

/** The 4 cards in version 1. Card last 4 digits are added later in the UI. */
export const DEFAULT_SOURCES: SourceInput[] = [
  { name: "UOB PPV", kind: "credit_card", issuer: "UOB" },
  { name: "Citi PremierMiles", kind: "credit_card", issuer: "Citi" },
  { name: "Citi Rewards", kind: "credit_card", issuer: "Citi" },
  { name: "OCBC 365", kind: "credit_card", issuer: "OCBC" },
];

/**
 * One-time setup: creates the 4 cards and the given categories (the sheet's
 * distinct Category values). Safe to run again: names that exist are skipped.
 *
 *   npx convex run spending/backfill:seed '{"categories":[{"name":"Food"}]}'
 */
export const seed = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    categories: v.array(v.object({ name: v.string(), kind: v.optional(categoryKind) })),
  },
  returns: v.object({
    userId: v.id("users"),
    sourcesCreated: v.array(v.string()),
    categoriesCreated: v.array(v.string()),
    skipped: v.array(v.string()),
  }),
  handler: async (ctx, args) => {
    const userId = args.userId ?? (await onlyUser(ctx));
    if ((await ctx.db.get(userId)) === null) throw new ConvexError("User not found");

    const sourcesCreated: string[] = [];
    const categoriesCreated: string[] = [];
    const skipped: string[] = [];

    for (const source of DEFAULT_SOURCES) {
      if (await findSourceByName(ctx, userId, source.name)) {
        skipped.push(`source: ${source.name}`);
        continue;
      }
      await insertSource(ctx, userId, source);
      sourcesCreated.push(source.name);
    }

    for (const category of args.categories) {
      if (await findCategoryByName(ctx, userId, category.name)) {
        skipped.push(`category: ${category.name.trim()}`);
        continue;
      }
      await insertCategory(ctx, userId, category);
      categoriesCreated.push(category.name.replace(/\s+/g, " ").trim());
    }

    return { userId, sourcesCreated, categoriesCreated, skipped };
  },
});

/** The app allows one GitHub account, so there should be exactly one user. */
async function onlyUser(ctx: MutationCtx): Promise<Id<"users">> {
  const users = await ctx.db.query("users").take(2);
  if (users.length !== 1) {
    throw new ConvexError(
      `Expected exactly one user, found ${users.length === 0 ? "none" : "more than one"}. Pass userId.`,
    );
  }
  return users[0]._id;
}
