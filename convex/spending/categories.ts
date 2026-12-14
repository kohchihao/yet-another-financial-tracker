import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, mutation, query, type MutationCtx } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { applyOrder, cleanName, insertCategory, listCategories } from "../lib/spending/catalog";
import { categoryKind } from "./validators";

/** Rows moved per mutation when a category is merged into another. */
const MERGE_BATCH = 200;

export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    return listCategories(ctx, userId, { includeArchived: args.includeArchived });
  },
});

export const create = mutation({
  args: { name: v.string(), kind: v.optional(categoryKind), color: v.optional(v.string()) },
  returns: v.id("categories"),
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    return insertCategory(ctx, userId, args);
  },
});

/** Rename, change kind or chart color. */
export const update = mutation({
  args: {
    id: v.id("categories"),
    name: v.optional(v.string()),
    kind: v.optional(categoryKind),
    color: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { id, name, kind, color }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    const patch: { name?: string; kind?: typeof kind; color?: string } = {};
    if (name !== undefined) {
      const cleaned = cleanName(name, "Category name", 40);
      const all = await listCategories(ctx, userId, { includeArchived: true });
      if (all.some((row) => row._id !== id && row.name.toLowerCase() === cleaned.toLowerCase())) {
        throw new ConvexError(`A category named "${cleaned}" already exists.`);
      }
      patch.name = cleaned;
    }
    if (kind !== undefined) patch.kind = kind;
    if (color !== undefined) patch.color = color;
    await ctx.db.patch(id, patch);
    return null;
  },
});

/** `ids` = every active category, in the new order. */
export const reorder = mutation({
  args: { ids: v.array(v.id("categories")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    const userId = await requireSessionUser(ctx);
    const current = await listCategories(ctx, userId, { includeArchived: true });
    await applyOrder(ctx, current, ids);
    return null;
  },
});

/**
 * Archives a category. A category that has rows or rules needs
 * `mergeIntoId`: its rules move at once, its rows move in batches, then it
 * is archived. An unused category is archived at once.
 */
export const archive = mutation({
  args: { id: v.id("categories"), mergeIntoId: v.optional(v.id("categories")) },
  returns: v.object({ movedRules: v.number(), rowsPending: v.boolean() }),
  handler: async (ctx, { id, mergeIntoId }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    const rules = await rulesForCategory(ctx, userId, id);
    const firstRow = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_categoryId_and_month", (q) =>
        q.eq("userId", userId).eq("categoryId", id),
      )
      .first();

    if (mergeIntoId === undefined) {
      if (rules.length > 0 || firstRow !== null) {
        throw new ConvexError("This category is in use. Pick a category to merge it into.");
      }
      await ctx.db.patch(id, { archivedAt: Date.now() });
      return { movedRules: 0, rowsPending: false };
    }

    if (mergeIntoId === id) throw new ConvexError("Pick a different category to merge into.");
    const target = assertOwned(await ctx.db.get(mergeIntoId), userId);
    if (target.archivedAt !== undefined) {
      throw new ConvexError("You can't merge into an archived category.");
    }
    for (const rule of rules) await ctx.db.patch(rule._id, { categoryId: mergeIntoId });
    await ctx.db.patch(id, { archivedAt: Date.now() });
    if (firstRow !== null) {
      await ctx.scheduler.runAfter(0, internal.spending.categories.moveRows, {
        userId,
        fromId: id,
        toId: mergeIntoId,
      });
    }
    return { movedRules: rules.length, rowsPending: firstRow !== null };
  },
});

export const unarchive = mutation({
  args: { id: v.id("categories") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    await ctx.db.patch(id, { archivedAt: undefined });
    return null;
  },
});

/** Moves one batch of rows to another category, then schedules the next. */
export const moveRows = internalMutation({
  args: { userId: v.id("users"), fromId: v.id("categories"), toId: v.id("categories") },
  returns: v.null(),
  handler: async (ctx, { userId, fromId, toId }) => {
    const rows = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_categoryId_and_month", (q) =>
        q.eq("userId", userId).eq("categoryId", fromId),
      )
      .take(MERGE_BATCH);
    for (const row of rows) await ctx.db.patch(row._id, { categoryId: toId });
    if (rows.length === MERGE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.spending.categories.moveRows, {
        userId,
        fromId,
        toId,
      });
    }
    return null;
  },
});

async function rulesForCategory(ctx: MutationCtx, userId: Id<"users">, categoryId: Id<"categories">) {
  // Rules are few (one per merchant at most), so a bounded scan is fine.
  const rules = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId))
    .take(5000);
  return rules.filter((rule) => rule.categoryId === categoryId);
}
