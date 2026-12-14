import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "../_generated/server";
import {
  findCategoryByName,
  findSourceByName,
  insertCategory,
  insertSource,
  listCategories,
  type SourceInput,
} from "../lib/spending/catalog";
import { monthOf } from "../lib/spending/dates";
import { dedupeKey } from "../lib/spending/dedupe";
import { normalisePattern } from "../lib/spending/merchant";
import { categoryKind, NON_SPENDING_TYPES, txnType, type TxnType } from "./validators";

/**
 * One-time backfill from the Google Sheet. Run by scripts/backfill-sheet.ts:
 *   1. seed: the 4 cards and the sheet's categories.
 *   2. importSheetBatch: up to MAX_BATCH rows of one card + statement month.
 *   3. seedRulesPage: merchant rules from the imported rows, page by page.
 *   4. summary: counts and sums, to check against the sheet.
 * Every step is safe to run again.
 */

/** Rows per importSheetBatch call. The script sends 200. */
export const MAX_BATCH = 500;
/** Rows read per seedRulesPage call. */
const RULE_PAGE = 500;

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
async function onlyUser(ctx: QueryCtx | MutationCtx): Promise<Id<"users">> {
  const users = await ctx.db.query("users").take(2);
  if (users.length !== 1) {
    throw new ConvexError(
      `Expected exactly one user, found ${users.length === 0 ? "none" : "more than one"}. Pass userId.`,
    );
  }
  return users[0]._id;
}

const sheetRow = v.object({
  txnDate: v.string(),
  postDate: v.optional(v.string()),
  description: v.string(),
  merchantKey: v.string(),
  category: v.string(),
  foreignCurrency: v.optional(v.string()),
  foreignAmount: v.optional(v.number()),
  amountCents: v.number(),
  type: txnType,
  excluded: v.boolean(),
  occurrence: v.number(),
});

/**
 * Imports rows of one card + statement month as an origin "backfill"
 * statement. Rows whose dedupe key exists are skipped, so a re-run adds
 * nothing. The statement totals are the sums of its own rows.
 */
export const importSheetBatch = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    card: v.string(),
    last4: v.optional(v.string()),
    statementMonth: v.string(),
    periodStart: v.string(),
    periodEnd: v.string(),
    rows: v.array(sheetRow),
  },
  returns: v.object({
    statementId: v.union(v.id("statements"), v.null()),
    inserted: v.number(),
    skipped: v.number(),
    reason: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    if (args.rows.length > MAX_BATCH) {
      throw new ConvexError(`At most ${MAX_BATCH} rows per batch.`);
    }
    const userId = args.userId ?? (await onlyUser(ctx));

    const source = await findSourceByName(ctx, userId, args.card);
    if (!source) throw new ConvexError(`No source named "${args.card}". Run seed first.`);
    if (args.last4 !== undefined) {
      if (!/^\d{4}$/.test(args.last4)) throw new ConvexError("last4 must be exactly 4 digits.");
      if (source.last4 === undefined) {
        await ctx.db.patch(source._id, { last4: args.last4 });
      } else if (source.last4 !== args.last4) {
        throw new ConvexError(`"${args.card}" has last 4 ${source.last4}, but the sheet says ${args.last4}.`);
      }
    }

    const categories = new Map(
      (await listCategories(ctx, userId, { includeArchived: true })).map((row) => [
        row.name.toLowerCase(),
        row._id,
      ]),
    );
    const missing = [
      ...new Set(
        args.rows
          .map((row) => row.category)
          .filter((name) => name !== "" && !categories.has(name.toLowerCase())),
      ),
    ];
    if (missing.length > 0) {
      throw new ConvexError(`Unknown categories: ${missing.join(", ")}. Run seed with them first.`);
    }

    let statement = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_sourceId_and_statementMonth", (q) =>
        q.eq("userId", userId).eq("sourceId", source._id).eq("statementMonth", args.statementMonth),
      )
      .first();
    if (statement && statement.origin !== "backfill") {
      // A real statement already covers this month. It wins over the sheet.
      return { statementId: null, inserted: 0, skipped: args.rows.length, reason: "statement exists" };
    }
    if (!statement) {
      const id = await ctx.db.insert("statements", {
        userId,
        sourceId: source._id,
        statementMonth: args.statementMonth,
        periodStart: args.periodStart,
        periodEnd: args.periodEnd,
        origin: "backfill",
        debitsCents: 0,
        creditsCents: 0,
        rowCount: 0,
        importedAt: Date.now(),
      });
      statement = (await ctx.db.get(id))!;
    }

    let debits = 0;
    let credits = 0;
    let inserted = 0;
    const now = Date.now();
    for (const row of args.rows) {
      const key = dedupeKey({ sourceId: source._id, ...row });
      const existing = await ctx.db
        .query("spendingTransactions")
        .withIndex("by_userId_and_dedupeKey", (q) => q.eq("userId", userId).eq("dedupeKey", key))
        .first();
      if (existing) continue;
      const categoryId = row.category === "" ? undefined : categories.get(row.category.toLowerCase());
      await ctx.db.insert("spendingTransactions", {
        userId,
        sourceId: source._id,
        statementId: statement._id,
        txnDate: row.txnDate,
        postDate: row.postDate,
        month: monthOf(row.txnDate),
        description: row.description,
        merchantKey: row.merchantKey,
        amountCents: row.amountCents,
        foreignCurrency: row.foreignCurrency,
        foreignAmount: row.foreignAmount,
        type: row.type,
        method: "card",
        categoryId,
        categorySource: categoryId ? "backfill" : "none",
        excluded: row.excluded,
        flags: [],
        needsReview: false,
        dedupeKey: key,
        createdAt: now,
      });
      inserted++;
      if (row.amountCents >= 0) debits += row.amountCents;
      else credits -= row.amountCents;
    }

    await ctx.db.patch(statement._id, {
      debitsCents: statement.debitsCents + debits,
      creditsCents: statement.creditsCents + credits,
      rowCount: statement.rowCount + inserted,
      periodStart:
        statement.periodStart === undefined || args.periodStart < statement.periodStart
          ? args.periodStart
          : statement.periodStart,
      periodEnd: args.periodEnd > statement.periodEnd ? args.periodEnd : statement.periodEnd,
    });
    return { statementId: statement._id, inserted, skipped: args.rows.length - inserted };
  },
});

const ruleCarry = v.object({
  merchantKey: v.string(),
  categoryId: v.union(v.id("categories"), v.null()),
  count: v.number(),
  sameCategory: v.boolean(),
  type: v.union(txnType, v.null()),
  allExcluded: v.boolean(),
});
type RuleCarry = typeof ruleCarry.type;

/**
 * Reads one page of rows in merchant key order and creates an exact
 * "seed" rule for each key whose rows (2 or more) all share one category.
 * Keys whose rows are all excluded also get setExcluded, and all bill
 * payments (or other non-spending type) get setType. The caller passes
 * back `cursor` and `carry` until `isDone`.
 */
export const seedRulesPage = internalMutation({
  args: {
    userId: v.optional(v.id("users")),
    paginationOpts: paginationOptsValidator,
    carry: v.union(ruleCarry, v.null()),
  },
  returns: v.object({
    isDone: v.boolean(),
    cursor: v.string(),
    carry: v.union(ruleCarry, v.null()),
    created: v.number(),
  }),
  handler: async (ctx, args) => {
    const userId = args.userId ?? (await onlyUser(ctx));
    const page = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_merchantKey_and_txnDate", (q) => q.eq("userId", userId))
      .paginate({ ...args.paginationOpts, numItems: Math.min(args.paginationOpts.numItems, RULE_PAGE) });

    let carry = args.carry;
    let created = 0;
    for (const row of page.page) {
      if (carry && carry.merchantKey === row.merchantKey) {
        carry.count++;
        if (carry.categoryId !== (row.categoryId ?? null)) carry.sameCategory = false;
        if (carry.type !== row.type) carry.type = null;
        carry.allExcluded &&= row.excluded;
        continue;
      }
      if (carry) created += await finishRuleKey(ctx, userId, carry);
      carry = {
        merchantKey: row.merchantKey,
        categoryId: row.categoryId ?? null,
        count: 1,
        sameCategory: true,
        type: row.type,
        allExcluded: row.excluded,
      };
    }
    if (page.isDone && carry) {
      created += await finishRuleKey(ctx, userId, carry);
      carry = null;
    }
    return { isDone: page.isDone, cursor: page.continueCursor, carry, created };
  },
});

async function finishRuleKey(ctx: MutationCtx, userId: Id<"users">, key: RuleCarry): Promise<number> {
  if (key.merchantKey === "" || key.count < 2 || !key.sameCategory || key.categoryId === null) return 0;
  const pattern = normalisePattern(key.merchantKey);
  const existing = await ctx.db
    .query("merchantRules")
    .withIndex("by_userId_and_pattern", (q) => q.eq("userId", userId).eq("pattern", pattern))
    .first();
  if (existing) return 0;
  const setType =
    key.type !== null && (NON_SPENDING_TYPES as readonly TxnType[]).includes(key.type) ? key.type : undefined;
  await ctx.db.insert("merchantRules", {
    userId,
    match: "exact",
    pattern,
    categoryId: key.categoryId,
    setType,
    setExcluded: key.allExcluded ? true : undefined,
    priority: 0,
    origin: "seed",
    status: "active",
    hits: key.count,
    createdAt: Date.now(),
  });
  return 1;
}

/**
 * Per statement: row count, totals and the spend that the sheet's Monthly
 * Summary tab shows (Purchase + Fee + Interest).
 */
export const summary = internalQuery({
  args: { userId: v.optional(v.id("users")) },
  returns: v.array(
    v.object({
      card: v.string(),
      statementMonth: v.string(),
      origin: v.string(),
      rowCount: v.number(),
      debitsCents: v.number(),
      creditsCents: v.number(),
      spendCents: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const userId = args.userId ?? (await onlyUser(ctx));
    const statements = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_statementMonth", (q) => q.eq("userId", userId))
      .take(500);
    const result = [];
    for (const statement of statements) {
      const source = await ctx.db.get(statement.sourceId);
      const rows = await ctx.db
        .query("spendingTransactions")
        .withIndex("by_statementId", (q) => q.eq("statementId", statement._id))
        .take(2000);
      const spendCents = rows
        .filter((row) => row.type === "purchase" || row.type === "fee" || row.type === "interest")
        .reduce((sum, row) => sum + row.amountCents, 0);
      result.push({
        card: source?.name ?? "?",
        statementMonth: statement.statementMonth,
        origin: statement.origin,
        rowCount: statement.rowCount,
        debitsCents: statement.debitsCents,
        creditsCents: statement.creditsCents,
        spendCents,
      });
    }
    return result;
  },
});
