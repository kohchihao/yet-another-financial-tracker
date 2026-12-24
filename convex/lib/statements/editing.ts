import { ConvexError } from "convex/values";
import type { Category } from "../../../features/statements/lib/schema";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { requireUser } from "../session";

/** The rows, if they all belong to the signed-in user; throws otherwise. */
export async function ownRows(ctx: MutationCtx, ids: Id<"spendRows">[]) {
  const userId = await requireUser(ctx);
  const rows = await Promise.all(ids.map((id) => ctx.db.get(id)));
  const owned = rows.filter((row): row is Doc<"spendRows"> => row?.userId === userId);
  if (owned.length !== ids.length) throw new ConvexError("Transaction not found.");
  return { userId, rows: owned };
}

/**
 * Sets the category of `rows` and returns how many rows changed. With
 * applyToMerchant, also saves a merchant rule for each row's merchantKey and
 * re-categorises the user's other rows of that merchant.
 */
export async function recategorise(
  ctx: MutationCtx,
  {
    userId,
    rows,
    category,
    applyToMerchant,
  }: {
    userId: Id<"users">;
    rows: Doc<"spendRows">[];
    category: Category;
    applyToMerchant?: boolean;
  },
) {
  const changed = new Set<Id<"spendRows">>();
  const update = async (row: Doc<"spendRows">) => {
    if (row.category === category) return;
    await ctx.db.patch(row._id, { category });
    changed.add(row._id);
  };
  for (const row of rows) await update(row);
  if (applyToMerchant) {
    for (const merchantKey of new Set(rows.map((row) => row.merchantKey))) {
      await saveMerchantRule(ctx, userId, merchantKey, category);
      const merchantRows = ctx.db
        .query("spendRows")
        .withIndex("by_userId_and_merchantKey", (q) => q.eq("userId", userId).eq("merchantKey", merchantKey));
      for await (const row of merchantRows) await update(row);
    }
  }
  return changed.size;
}

/** Agents read rules through list_categories and apply them on later imports; the server does not. */
async function saveMerchantRule(ctx: MutationCtx, userId: Id<"users">, merchantKey: string, category: Category) {
  const rule = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_merchantKey", (q) => q.eq("userId", userId).eq("merchantKey", merchantKey))
    .unique();
  if (rule) await ctx.db.patch(rule._id, { category });
  else await ctx.db.insert("merchantRules", { userId, merchantKey, category });
}
