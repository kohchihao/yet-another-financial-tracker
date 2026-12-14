import { ConvexError, v } from "convex/values";
import { mutation } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { addManualExpense, todaySgt } from "../lib/spending/manualExpense";
import { paymentMethod } from "./validators";

/**
 * Add expense (the dashboard sheet): one row with no statement. No
 * sourceId means Cash. The category is Marcus's own choice, so it is not
 * sent to review; a flag (a possible duplicate) still is.
 */
export const add = mutation({
  args: {
    txnDate: v.string(),
    description: v.string(),
    amount: v.string(),
    sourceId: v.optional(v.id("fundingSources")),
    method: v.optional(paymentMethod),
    categoryId: v.optional(v.id("categories")),
    notes: v.optional(v.string()),
  },
  returns: v.object({
    id: v.id("spendingTransactions"),
    needsReview: v.boolean(),
    possibleDuplicate: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    const source = args.sourceId ? assertOwned(await ctx.db.get(args.sourceId), userId) : undefined;
    const category = args.categoryId ? assertOwned(await ctx.db.get(args.categoryId), userId) : undefined;
    if (category?.archivedAt !== undefined) throw new ConvexError(`${category.name} is archived.`);
    const now = Date.now();
    const result = await addManualExpense(ctx, {
      userId,
      by: "user",
      source,
      category,
      txnDate: args.txnDate,
      description: args.description,
      amount: args.amount,
      method: args.method,
      notes: args.notes,
      today: todaySgt(now),
      now,
    });
    return {
      id: result.id,
      needsReview: result.needsReview,
      possibleDuplicate: result.flags.includes("possible_duplicate"),
    };
  },
});
