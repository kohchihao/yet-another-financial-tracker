import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { CategorySource, Flag } from "../../spending/validators";
import { findTwins } from "./flags";
import { normalisePattern } from "./merchant";

/** Rows of one merchant that "Use for all" may change in one mutation. */
export const MERCHANT_ROW_LIMIT = 500;

/** Priority of rules learned from review: above seed rules (0). */
export const REVIEW_RULE_PRIORITY = 10;

/** Categories that a newer rule may overwrite. User and backfill choices stay. */
const OPEN_SOURCES: readonly CategorySource[] = ["agent", "none", "rule"];

/**
 * A row needs review while it has a flag, or while its category is only
 * the agent's guess.
 */
export function needsReviewFor(flags: readonly Flag[], categorySource: CategorySource): boolean {
  return flags.length > 0 || categorySource === "agent";
}

/** The fields to patch when a category is set on a row. */
export function categoryPatch(
  row: Pick<Doc<"spendingTransactions">, "flags">,
  categoryId: Id<"categories">,
  categorySource: CategorySource,
) {
  const flags = row.flags.filter((flag) => flag !== "uncategorised");
  return { categoryId, categorySource, flags, needsReview: needsReviewFor(flags, categorySource) };
}

/** The fields to patch when a row is marked reviewed: every flag clears. */
export function reviewedPatch(row: Pick<Doc<"spendingTransactions">, "categoryId" | "categorySource">, now: number) {
  // A row with no category keeps its "uncategorised" flag: marking it OK does not give it one.
  const flags: Flag[] = row.categoryId === undefined ? ["uncategorised"] : [];
  const categorySource: CategorySource = row.categorySource === "agent" ? "user" : row.categorySource;
  return { flags, categorySource, needsReview: needsReviewFor(flags, categorySource), reviewedAt: now };
}

/**
 * Creates or updates the exact, active rule for a merchant key, as
 * "Use for all [merchant]" does. Returns the rule id.
 */
export async function upsertReviewRule(
  ctx: MutationCtx,
  userId: Id<"users">,
  merchantKey: string,
  fields: { categoryId: Id<"categories">; setExcluded?: boolean },
): Promise<Id<"merchantRules">> {
  const pattern = normalisePattern(merchantKey);
  const existing = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_pattern", (q) => q.eq("userId", userId).eq("pattern", pattern))
    .take(20);
  const rule = existing.find((r) => r.match === "exact" && r.sourceId === undefined && r.status === "active");
  if (rule) {
    await ctx.db.patch(rule._id, {
      categoryId: fields.categoryId,
      ...(fields.setExcluded !== undefined ? { setExcluded: fields.setExcluded } : {}),
      priority: Math.max(rule.priority, REVIEW_RULE_PRIORITY),
    });
    return rule._id;
  }
  return ctx.db.insert("merchantRules", {
    userId,
    match: "exact",
    pattern,
    categoryId: fields.categoryId,
    ...(fields.setExcluded !== undefined ? { setExcluded: fields.setExcluded } : {}),
    priority: REVIEW_RULE_PRIORITY,
    origin: "review",
    status: "active",
    hits: 0,
    createdAt: Date.now(),
  });
}

/**
 * Gives the other rows of a merchant the new category, as a rule would.
 * Rows whose category came from Marcus (by hand or from his sheet) stay.
 * Returns the number of rows changed.
 */
export async function applyCategoryToMerchantRows(
  ctx: MutationCtx,
  userId: Id<"users">,
  merchantKey: string,
  categoryId: Id<"categories">,
  skipId?: Id<"spendingTransactions">,
): Promise<number> {
  const rows = await ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_merchantKey_and_txnDate", (q) =>
      q.eq("userId", userId).eq("merchantKey", merchantKey),
    )
    .take(MERCHANT_ROW_LIMIT);
  let changed = 0;
  for (const row of rows) {
    if (row._id === skipId || !OPEN_SOURCES.includes(row.categorySource)) continue;
    if (row.categoryId === categoryId && row.categorySource === "rule") continue;
    await ctx.db.patch(row._id, categoryPatch(row, categoryId, "rule"));
    changed++;
  }
  return changed;
}

/** Sets `excluded` on the other rows of a merchant, as an exclusion rule would. */
export async function applyExcludedToMerchantRows(
  ctx: MutationCtx,
  userId: Id<"users">,
  merchantKey: string,
  excluded: boolean,
  skipId?: Id<"spendingTransactions">,
): Promise<number> {
  const rows = await ctx.db
    .query("spendingTransactions")
    .withIndex("by_userId_and_merchantKey_and_txnDate", (q) =>
      q.eq("userId", userId).eq("merchantKey", merchantKey),
    )
    .take(MERCHANT_ROW_LIMIT);
  let changed = 0;
  for (const row of rows) {
    if (row._id === skipId || row.excluded === excluded) continue;
    await ctx.db.patch(row._id, { excluded });
    changed++;
  }
  return changed;
}

/**
 * Marks stored rows as possible duplicates of a new row, so either row can
 * be kept from the review list.
 */
export async function flagTwins(ctx: MutationCtx, ids: Iterable<Id<"spendingTransactions">>): Promise<void> {
  for (const id of new Set(ids)) {
    const other = await ctx.db.get(id);
    if (!other || other.flags.includes("possible_duplicate")) continue;
    const flags: Flag[] = [...other.flags, "possible_duplicate"];
    await ctx.db.patch(id, { flags, needsReview: true, reviewedAt: undefined });
  }
}

/**
 * After a row is deleted, each of its twins (see findTwins) loses the
 * possible_duplicate flag when it has no twin left. Call after the delete.
 */
export async function clearDuplicateTwins(
  ctx: MutationCtx,
  deleted: Pick<
    Doc<"spendingTransactions">,
    "userId" | "sourceId" | "txnDate" | "amountCents" | "merchantKey" | "statementId"
  >,
): Promise<number> {
  const twins = await findTwins(ctx, deleted.userId, { ...deleted, manual: deleted.statementId === undefined });
  let cleared = 0;
  for (const row of twins) {
    if (!row.flags.includes("possible_duplicate")) continue;
    const left = await findTwins(
      ctx,
      row.userId,
      { ...row, manual: row.statementId === undefined },
      { id: row._id, statementId: row.statementId },
    );
    if (left.length > 0) continue;
    const flags = row.flags.filter((f) => f !== "possible_duplicate");
    await ctx.db.patch(row._id, { flags, needsReview: needsReviewFor(flags, row.categorySource) });
    cleared++;
  }
  return cleared;
}
