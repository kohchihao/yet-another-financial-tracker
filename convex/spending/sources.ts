import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { seedBankRules } from "../lib/spending/bank";
import {
  applyOrder,
  assertValidSourceFields,
  cleanName,
  insertSource,
  listSources,
} from "../lib/spending/catalog";
import { sourceKind } from "./validators";

/** Cards, bank accounts and cash, in the user's order. */
export const list = query({
  args: { includeArchived: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    return listSources(ctx, userId, { includeArchived: args.includeArchived });
  },
});

export const create = mutation({
  args: {
    name: v.string(),
    kind: sourceKind,
    issuer: v.string(),
    last4: v.optional(v.string()),
    statementDay: v.optional(v.number()),
    activeFromMonth: v.optional(v.string()),
  },
  returns: v.id("fundingSources"),
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    const id = await insertSource(ctx, userId, args);
    if (args.kind === "bank_account") await seedBankRules(ctx, userId, { _id: id, kind: args.kind });
    return id;
  },
});

export const update = mutation({
  args: {
    id: v.id("fundingSources"),
    name: v.optional(v.string()),
    issuer: v.optional(v.string()),
    last4: v.optional(v.string()),
    statementDay: v.optional(v.number()),
    activeFromMonth: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { id, ...fields }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    assertValidSourceFields(fields);
    const patch: Partial<typeof fields> = { ...fields };
    if (fields.name !== undefined) {
      const name = cleanName(fields.name, "Source name");
      const others = await listSources(ctx, userId, { includeArchived: true });
      if (others.some((row) => row._id !== id && row.name.toLowerCase() === name.toLowerCase())) {
        throw new ConvexError(`A source named "${name}" already exists.`);
      }
      patch.name = name;
    }
    if (fields.issuer !== undefined) patch.issuer = cleanName(fields.issuer, "Issuer");
    await ctx.db.patch(id, patch);
    return null;
  },
});

/** Hides a source from pickers. Its statements and rows stay. */
export const archive = mutation({
  args: { id: v.id("fundingSources") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    await ctx.db.patch(id, { archivedAt: Date.now() });
    return null;
  },
});

export const unarchive = mutation({
  args: { id: v.id("fundingSources") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    assertOwned(await ctx.db.get(id), userId);
    await ctx.db.patch(id, { archivedAt: undefined });
    return null;
  },
});

/** `ids` = every active source, in the new order. */
export const reorder = mutation({
  args: { ids: v.array(v.id("fundingSources")) },
  returns: v.null(),
  handler: async (ctx, { ids }) => {
    const userId = await requireSessionUser(ctx);
    const current = await listSources(ctx, userId, { includeArchived: true });
    await applyOrder(ctx, current, ids);
    return null;
  },
});
