import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { normalisePattern } from "../lib/spending/merchant";
import { categoryPatch, REVIEW_RULE_PRIORITY } from "../lib/spending/review";
import { ruleMatches } from "../lib/spending/rules";
import { ruleMatch } from "./validators";

/**
 * The Rules tab on the Import page. Marcus can list, preview, edit and
 * delete rules, and approve or reject the rules agents suggest. (Agents
 * can only suggest; see convex/spending/mcp.ts.)
 */

const RULES_MAX = 1000;
/** Open rows an approval looks at. */
const OPEN_ROWS_LIMIT = 1000;
/** Rows a preview scans for prefix and contains rules. */
const PREVIEW_SCAN_LIMIT = 5000;
const PREVIEW_SAMPLE = 5;

type RulePattern = Pick<Doc<"merchantRules">, "match" | "pattern" | "sourceId">;

function matchesRow(rule: RulePattern, row: Doc<"spendingTransactions">): boolean {
  if (rule.sourceId !== undefined && rule.sourceId !== row.sourceId) return false;
  return ruleMatches(rule, row.merchantKey);
}

/** A row a newly approved rule may categorise: no category yet, or only the agent's guess. */
function isOpen(row: Doc<"spendingTransactions">): boolean {
  return row.categorySource === "none" || row.categorySource === "agent";
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireSessionUser(ctx);
    const byStatus = (status: "active" | "suggested") =>
      ctx.db
        .query("merchantRules")
        .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", status))
        .order("desc")
        .take(RULES_MAX);
    const [suggested, active] = await Promise.all([byStatus("suggested"), byStatus("active")]);
    active.sort((a, b) => b.priority - a.priority || a.pattern.localeCompare(b.pattern));
    return { suggested, active };
  },
});

async function previewRows(ctx: QueryCtx | MutationCtx, userId: Id<"users">, rule: RulePattern) {
  const rows =
    rule.match === "exact"
      ? await ctx.db
          .query("spendingTransactions")
          .withIndex("by_userId_and_merchantKey_and_txnDate", (q) => q.eq("userId", userId).eq("merchantKey", rule.pattern))
          .order("desc")
          .take(PREVIEW_SCAN_LIMIT)
      : await ctx.db
          .query("spendingTransactions")
          .withIndex("by_userId_and_txnDate", (q) => q.eq("userId", userId))
          .order("desc")
          .take(PREVIEW_SCAN_LIMIT);
  return rows.filter((row) => matchesRow(rule, row));
}

/** Rows a rule would match: how many, how many are open, and a few examples. */
export const preview = query({
  args: { match: ruleMatch, pattern: v.string(), sourceId: v.optional(v.id("fundingSources")) },
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    const pattern = normalisePattern(args.pattern);
    if (pattern.length === 0) return { matched: 0, open: 0, samples: [] };
    const rows = await previewRows(ctx, userId, { match: args.match, pattern, sourceId: args.sourceId });
    return {
      matched: rows.length,
      open: rows.filter(isOpen).length,
      samples: [...new Set(rows.map((row) => row.description))].slice(0, PREVIEW_SAMPLE),
    };
  },
});

async function ownedRule(ctx: MutationCtx, userId: Id<"users">, id: Id<"merchantRules">) {
  return assertOwned(await ctx.db.get(id), userId);
}

/**
 * Approves an agent's suggestion: the rule becomes active at the review
 * priority, and applies to open rows (no category, or the agent's guess)
 * that need review. Rows Marcus or the backfill categorised stay.
 */
export const approve = mutation({
  args: { id: v.id("merchantRules") },
  returns: v.object({ applied: v.number() }),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const rule = await ownedRule(ctx, userId, id);
    if (rule.status !== "suggested") throw new ConvexError("This rule is already active.");
    const category = await ctx.db.get(rule.categoryId);
    if (!category || category.archivedAt !== undefined) {
      throw new ConvexError("The rule's category is archived. Reject the rule, or restore the category first.");
    }

    const open = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_needsReview_and_txnDate", (q) => q.eq("userId", userId).eq("needsReview", true))
      .take(OPEN_ROWS_LIMIT);
    let applied = 0;
    for (const row of open) {
      if (!isOpen(row) || !matchesRow(rule, row)) continue;
      await ctx.db.patch(row._id, {
        ...categoryPatch(row, rule.categoryId, "rule"),
        ...(rule.setType !== undefined ? { type: rule.setType } : {}),
        ...(rule.setExcluded !== undefined ? { excluded: rule.setExcluded } : {}),
      });
      applied++;
    }
    await ctx.db.patch(id, {
      status: "active",
      approvedAt: Date.now(),
      priority: Math.max(rule.priority, REVIEW_RULE_PRIORITY),
      hits: rule.hits + applied,
    });
    return { applied };
  },
});

/** Rejects an agent's suggestion. It is deleted, so an agent may suggest it again later. */
export const reject = mutation({
  args: { id: v.id("merchantRules") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const rule = await ownedRule(ctx, userId, id);
    if (rule.status !== "suggested") throw new ConvexError("Only suggested rules can be rejected. Delete an active rule instead.");
    await ctx.db.delete(id);
    return null;
  },
});

/** Edits the pattern and match type of a rule. Rows already categorised keep their category. */
export const update = mutation({
  args: { id: v.id("merchantRules"), pattern: v.string(), match: ruleMatch },
  returns: v.null(),
  handler: async (ctx, args) => {
    const userId = await requireSessionUser(ctx);
    const rule = await ownedRule(ctx, userId, args.id);
    const pattern = normalisePattern(args.pattern);
    if (pattern.length < 2 || pattern.length > 80) throw new ConvexError("A pattern is 2 to 80 characters.");
    const same = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_pattern", (q) => q.eq("userId", userId).eq("pattern", pattern))
      .take(50);
    if (same.some((r) => r._id !== rule._id && r.match === args.match && r.sourceId === rule.sourceId && r.status === rule.status)) {
      throw new ConvexError(`A ${args.match} rule for "${pattern}" already exists.`);
    }
    await ctx.db.patch(args.id, { pattern, match: args.match });
    return null;
  },
});

/** Deletes a rule. Rows it categorised keep their category. */
export const remove = mutation({
  args: { id: v.id("merchantRules") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    await ownedRule(ctx, userId, id);
    await ctx.db.delete(id);
    return null;
  },
});
