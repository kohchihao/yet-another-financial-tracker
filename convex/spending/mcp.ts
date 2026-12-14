/**
 * Spending functions behind the MCP endpoint (lib/mcp/spending.ts).
 *
 * Like convex/mcp.ts, every function takes the raw API key and resolves the
 * user server-side with requireApiKeyUser. No userId argument, ever.
 *
 * Not here, on purpose (Marcus, Dec 14): deleting statements or rows,
 * changing or deleting rules, creating or changing categories. An agent can
 * only suggest a rule; it does nothing until Marcus approves it on the site.
 */
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import { requireApiKeyUser } from "../lib/apiKeys";
import { listCategories, listSources } from "../lib/spending/catalog";
import { addMonths, isIsoMonth } from "../lib/spending/dates";
import { filteredQuery } from "../lib/spending/filteredQuery";
import { importResult, importStatementInput, runStatementImport } from "../lib/spending/importStatement";
import { addManualExpense, todaySgt } from "../lib/spending/manualExpense";
import { merchantKey, normalisePattern } from "../lib/spending/merchant";
import { formatSgd } from "../lib/spending/money";
import { categoryPatch } from "../lib/spending/review";
import { matchRule, ruleMatches } from "../lib/spending/rules";
import { assertMonth, isSpending, monthsBetween } from "../lib/spending/spend";
import { byCategory, rowsInMonth, sumSpend } from "../lib/spending/totals";
import { paymentMethod, ruleMatch, txnType } from "./validators";

const LIST_LIMIT_MAX = 200;
const FILE_LOOKUP_MAX = 100;
const RULES_MAX = 1000;
const OPEN_SUGGESTIONS_MAX = 200;
const NOTES_MAX = 500;
const REASON_MAX = 300;
const REVIEW_CAP = 1000;

/** The app's reference time zone is Singapore (UTC+8, no DST). */
function currentMonthSgt(now = Date.now()): string {
  return new Date(now + 8 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function idOf<T extends "fundingSources" | "categories" | "spendingTransactions">(
  ctx: QueryCtx | MutationCtx,
  table: T,
  raw: string,
  label: string,
): Id<T> {
  const id = ctx.db.normalizeId(table, raw);
  if (!id) throw new ConvexError({ code: "not_found", message: `No ${label} with id "${raw}".` });
  return id;
}

async function ownedSource(ctx: QueryCtx | MutationCtx, userId: Id<"users">, raw: string) {
  const source = await ctx.db.get(idOf(ctx, "fundingSources", raw, "source"));
  if (!source || source.userId !== userId) {
    throw new ConvexError({ code: "unknown_source", message: `No source with id "${raw}". Use an id from list_sources.` });
  }
  return source;
}

async function ownedCategory(ctx: QueryCtx | MutationCtx, userId: Id<"users">, raw: string) {
  const category = await ctx.db.get(idOf(ctx, "categories", raw, "category"));
  if (!category || category.userId !== userId || category.archivedAt !== undefined) {
    throw new ConvexError({ code: "unknown_category", message: `No category with id "${raw}". Use an id from list_categories.` });
  }
  return category;
}

/** Row shape for agents: no userId, names next to ids, amounts in cents and as text. */
function publicRow(
  row: Doc<"spendingTransactions">,
  names: { sources: Map<string, string>; categories: Map<string, string> },
) {
  return {
    id: row._id,
    txnDate: row.txnDate,
    postDate: row.postDate ?? null,
    description: row.description,
    merchantKey: row.merchantKey,
    amountCents: row.amountCents,
    amount: formatSgd(row.amountCents),
    foreignCurrency: row.foreignCurrency ?? null,
    foreignAmount: row.foreignAmount ?? null,
    type: row.type,
    method: row.method,
    sourceId: row.sourceId,
    source: names.sources.get(row.sourceId) ?? null,
    categoryId: row.categoryId ?? null,
    category: row.categoryId ? (names.categories.get(row.categoryId) ?? null) : null,
    categorySource: row.categorySource,
    excluded: row.excluded,
    flags: row.flags,
    needsReview: row.needsReview,
    notes: row.notes ?? null,
    statementId: row.statementId ?? null,
  };
}

async function nameMaps(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
  const sources = await listSources(ctx, userId, { includeArchived: true });
  const categories = await listCategories(ctx, userId, { includeArchived: true });
  return {
    sources: new Map<string, string>(
      sources.map((s) => [s._id, s.last4 ? `${s.name} •• ${s.last4}` : s.name]),
    ),
    categories: new Map<string, string>(categories.map((c) => [c._id, c.name])),
  };
}

// ---------------------------------------------------------------- reads

export const listSourcesForKey = query({
  args: { apiKey: v.string() },
  handler: async (ctx, { apiKey }) => {
    const { userId } = await requireApiKeyUser(ctx, apiKey);
    const sources = await listSources(ctx, userId, { includeArchived: false });
    return sources.map((s) => ({
      id: s._id,
      name: s.name,
      kind: s.kind,
      issuer: s.issuer,
      last4: s.last4 ?? null,
      statementDay: s.statementDay ?? null,
    }));
  },
});

export const listCategoriesForKey = query({
  args: { apiKey: v.string() },
  handler: async (ctx, { apiKey }) => {
    const { userId } = await requireApiKeyUser(ctx, apiKey);
    const categories = await listCategories(ctx, userId, { includeArchived: false });
    return categories.map((c) => ({ id: c._id, name: c.name, kind: c.kind }));
  },
});

/** All rules (active and suggested), or with `merchantKey`, the active rule that matches it. */
export const listRules = query({
  args: { apiKey: v.string(), merchantKey: v.optional(v.string()), sourceId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const names = await nameMaps(ctx, userId);
    const active = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", "active"))
      .order("desc")
      .take(RULES_MAX);
    const toPublic = (r: Doc<"merchantRules">) => ({
      id: r._id,
      match: r.match,
      pattern: r.pattern,
      category: names.categories.get(r.categoryId) ?? null,
      categoryId: r.categoryId,
      sourceId: r.sourceId ?? null,
      setType: r.setType ?? null,
      setExcluded: r.setExcluded ?? null,
      priority: r.priority,
      status: r.status,
      origin: r.origin,
    });

    if (args.merchantKey !== undefined) {
      // Accept a description or a key: both normalise to the same key.
      const key = merchantKey(args.merchantKey) || normalisePattern(args.merchantKey);
      const source = args.sourceId ? await ownedSource(ctx, userId, args.sourceId) : null;
      const rule = source
        ? matchRule(active, { merchantKey: key, sourceId: source._id })
        : (active
            .filter((r) => r.sourceId === undefined && ruleMatches(r, key))
            .sort((a, b) => b.priority - a.priority || b.pattern.length - a.pattern.length)[0] ?? null);
      return { merchantKey: key, rule: rule ? toPublic(rule) : null, rules: [] };
    }

    const suggested = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", "suggested"))
      .take(OPEN_SUGGESTIONS_MAX);
    return { merchantKey: null, rule: null, rules: [...active, ...suggested].map(toPublic) };
  },
});

/** Status per Drive file: new, imported, skipped or failed. Looks up by id, then by md5. */
export const getFileStatus = query({
  args: { apiKey: v.string(), driveFileIds: v.array(v.string()), fileMd5s: v.optional(v.array(v.string())) },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    if (args.driveFileIds.length > FILE_LOOKUP_MAX) {
      throw new ConvexError({ code: "bad_input", message: `At most ${FILE_LOOKUP_MAX} files per call.` });
    }
    if (args.fileMd5s && args.fileMd5s.length !== args.driveFileIds.length) {
      throw new ConvexError({ code: "bad_input", message: "fileMd5s must line up with driveFileIds (same length and order)." });
    }
    const results = [];
    for (const [i, driveFileId] of args.driveFileIds.entries()) {
      let file = await ctx.db
        .query("driveFiles")
        .withIndex("by_userId_and_driveFileId", (q) => q.eq("userId", userId).eq("driveFileId", driveFileId))
        .unique();
      const md5 = args.fileMd5s?.[i]?.trim();
      if ((!file || file.status !== "imported") && md5) {
        const byMd5 = await ctx.db
          .query("driveFiles")
          .withIndex("by_userId_and_fileMd5", (q) => q.eq("userId", userId).eq("fileMd5", md5))
          .first();
        if (byMd5?.status === "imported") file = byMd5;
      }
      results.push({
        driveFileId,
        status: file?.status ?? ("new" as const),
        reason: file?.reason ?? null,
        statementId: file?.statementId ?? null,
        attempts: file?.attempts ?? 0,
        matchedBy: !file ? null : file.driveFileId === driveFileId ? "driveFileId" : "fileMd5",
      });
    }
    return results;
  },
});

/** Card and bank statements with no import, per source and statement month. */
export const listMissingStatements = query({
  args: { apiKey: v.string(), fromMonth: v.string(), toMonth: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const toMonth = args.toMonth ?? addMonths(currentMonthSgt(), -1);
    if (!isIsoMonth(args.fromMonth) || !isIsoMonth(toMonth) || args.fromMonth > toMonth) {
      throw new ConvexError({ code: "bad_input", message: "fromMonth and toMonth must be YYYY-MM, fromMonth first." });
    }
    const months = monthsBetween(args.fromMonth, toMonth);
    const statements = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_statementMonth", (q) =>
        q.eq("userId", userId).gte("statementMonth", args.fromMonth).lte("statementMonth", toMonth),
      )
      .take(2000);
    const have = new Set(statements.map((s) => `${s.sourceId}|${s.statementMonth}`));
    const sources = (await listSources(ctx, userId, { includeArchived: false })).filter((s) => s.kind !== "cash");
    const missing = [];
    for (const source of sources) {
      for (const month of months) {
        if (source.activeFromMonth !== undefined && month < source.activeFromMonth) continue;
        if (have.has(`${source._id}|${month}`)) continue;
        missing.push({
          sourceId: source._id,
          source: source.last4 ? `${source.name} •• ${source.last4}` : source.name,
          issuer: source.issuer,
          statementMonth: month,
        });
      }
    }
    return { fromMonth: args.fromMonth, toMonth, missing };
  },
});

export const listSpending = query({
  args: {
    apiKey: v.string(),
    month: v.optional(v.string()),
    sourceId: v.optional(v.string()),
    categoryId: v.optional(v.string()),
    flaggedOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    if (args.month !== undefined) assertMonth(args.month);
    const sourceId = args.sourceId ? (await ownedSource(ctx, userId, args.sourceId))._id : undefined;
    const categoryId = args.categoryId ? (await ownedCategory(ctx, userId, args.categoryId))._id : undefined;
    const limit = Math.max(1, Math.min(LIST_LIMIT_MAX, Math.floor(args.limit ?? 50)));
    const page = await filteredQuery(ctx, userId, {
      month: args.month,
      sourceId,
      categoryId,
      flaggedOnly: args.flaggedOnly,
    }).paginate({ numItems: limit, cursor: args.cursor ?? null });
    const names = await nameMaps(ctx, userId);
    return {
      rows: page.page.map((row) => publicRow(row, names)),
      nextCursor: page.isDone ? null : page.continueCursor,
    };
  },
});

/** One month by transaction date: spend by category and by source, and the review count. */
export const getSpendingSummary = query({
  args: { apiKey: v.string(), month: v.string() },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const rows = await rowsInMonth(ctx, userId, args.month);
    const names = await nameMaps(ctx, userId);
    const spendCents = sumSpend(rows);
    const bySource = new Map<string, { cents: number; count: number }>();
    for (const row of rows) {
      if (!isSpending(row)) continue;
      const entry = bySource.get(row.sourceId) ?? { cents: 0, count: 0 };
      entry.cents += row.amountCents;
      entry.count += 1;
      bySource.set(row.sourceId, entry);
    }
    const review = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_userId_and_needsReview_and_txnDate", (q) => q.eq("userId", userId).eq("needsReview", true))
      .take(REVIEW_CAP + 1);
    return {
      month: args.month,
      groupedBy: "transaction date",
      rowCount: rows.length,
      spendCents,
      spend: formatSgd(spendCents),
      byCategory: byCategory(rows).map((c) => ({
        categoryId: c.categoryId,
        category: c.categoryId ? (names.categories.get(c.categoryId) ?? null) : "Uncategorised",
        cents: c.cents,
        amount: formatSgd(c.cents),
        count: c.count,
      })),
      bySource: [...bySource].map(([id, t]) => ({
        sourceId: id,
        source: names.sources.get(id) ?? null,
        cents: t.cents,
        amount: formatSgd(t.cents),
        count: t.count,
      })),
      reviewCount: Math.min(review.length, REVIEW_CAP),
      reviewMonthCount: rows.filter((r) => r.needsReview).length,
    };
  },
});

// ---------------------------------------------------------------- writes

export const importStatement = mutation({
  args: { apiKey: v.string(), input: importStatementInput },
  returns: importResult,
  handler: async (ctx, { apiKey, input }) => {
    const { userId, keyId } = await requireApiKeyUser(ctx, apiKey);
    return runStatementImport(ctx, { userId, apiKeyId: keyId, origin: "mcp", input });
  },
});

/** Records a Drive file the agent skipped or could not import. Never overrides an import. */
export const recordFileStatus = mutation({
  args: {
    apiKey: v.string(),
    driveFileId: v.string(),
    fileName: v.string(),
    fileMd5: v.optional(v.string()),
    status: v.union(v.literal("skipped"), v.literal("failed")),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const driveFileId = args.driveFileId.trim();
    if (driveFileId === "") throw new ConvexError({ code: "bad_input", message: "driveFileId is empty." });
    const reason = args.reason.trim().slice(0, REASON_MAX);
    if (reason === "") throw new ConvexError({ code: "bad_input", message: "Give a short reason." });
    const existing = await ctx.db
      .query("driveFiles")
      .withIndex("by_userId_and_driveFileId", (q) => q.eq("userId", userId).eq("driveFileId", driveFileId))
      .unique();
    if (existing?.status === "imported") {
      return { ok: false, status: "imported" as const, statementId: existing.statementId ?? null, message: "This file is already imported. Nothing changed." };
    }
    const fields = {
      fileName: args.fileName.trim().slice(0, 200) || driveFileId,
      fileMd5: args.fileMd5?.trim() || existing?.fileMd5,
      status: args.status,
      reason,
      updatedAt: Date.now(),
    };
    if (existing) {
      await ctx.db.patch(existing._id, { ...fields, attempts: existing.attempts + 1 });
    } else {
      await ctx.db.insert("driveFiles", { userId, driveFileId, ...fields, attempts: 1 });
    }
    return { ok: true, status: args.status, statementId: null, message: "Recorded." };
  },
});

/**
 * An agent's edit to one row. A category set here is the agent's guess, so
 * the row goes to review (categorySource "agent"); a change to `excluded`
 * goes to review too. Notes are free text. There is no delete.
 */
export const updateTransaction = mutation({
  args: {
    apiKey: v.string(),
    id: v.string(),
    categoryId: v.optional(v.string()),
    excluded: v.optional(v.boolean()),
    notes: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const id = idOf(ctx, "spendingTransactions", args.id, "transaction");
    const row = await ctx.db.get(id);
    if (!row || row.userId !== userId) {
      throw new ConvexError({ code: "not_found", message: `No transaction with id "${args.id}".` });
    }
    if (args.categoryId === undefined && args.excluded === undefined && args.notes === undefined) {
      throw new ConvexError({ code: "bad_input", message: "Give categoryId, excluded or notes." });
    }
    let patch: Partial<Doc<"spendingTransactions">> = {};
    if (args.categoryId !== undefined) {
      const category = await ownedCategory(ctx, userId, args.categoryId);
      if (row.categorySource === "user" && row.categoryId !== category._id) {
        throw new ConvexError({
          code: "user_category",
          message: "Marcus set this row's category by hand. Agents do not change it.",
        });
      }
      patch = { ...patch, ...categoryPatch(row, category._id, "agent"), needsReview: true, reviewedAt: undefined };
    }
    if (args.excluded !== undefined && args.excluded !== row.excluded) {
      patch = { ...patch, excluded: args.excluded, needsReview: true, reviewedAt: undefined };
    }
    if (args.notes !== undefined) {
      const notes = args.notes.trim();
      if (notes.length > NOTES_MAX) {
        throw new ConvexError({ code: "bad_input", message: `Notes are at most ${NOTES_MAX} characters.` });
      }
      patch.notes = notes === "" ? undefined : notes;
    }
    await ctx.db.patch(id, patch);
    const names = await nameMaps(ctx, userId);
    return publicRow((await ctx.db.get(id))!, names);
  },
});

/**
 * add_expense: one expense with no statement (cash, or a PayNow before the
 * bank statement). No sourceId means Cash. A category from the agent goes
 * to review like any agent category. Sending the same expense again within
 * a minute is refused as a retry unless allowDuplicate is set.
 */
export const addExpense = mutation({
  args: {
    apiKey: v.string(),
    txnDate: v.string(),
    description: v.string(),
    amount: v.string(),
    sourceId: v.optional(v.string()),
    method: v.optional(paymentMethod),
    categoryId: v.optional(v.string()),
    notes: v.optional(v.string()),
    allowDuplicate: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const { userId } = await requireApiKeyUser(ctx, args.apiKey);
    const source = args.sourceId === undefined ? undefined : await ownedSource(ctx, userId, args.sourceId);
    const category = args.categoryId === undefined ? undefined : await ownedCategory(ctx, userId, args.categoryId);
    const now = Date.now();
    const result = await addManualExpense(ctx, {
      userId,
      by: "agent",
      source,
      category,
      txnDate: args.txnDate,
      description: args.description,
      amount: args.amount,
      method: args.method,
      notes: args.notes,
      allowDuplicate: args.allowDuplicate,
      today: todaySgt(now),
      now,
    });
    const names = await nameMaps(ctx, userId);
    return {
      ...publicRow((await ctx.db.get(result.id))!, names),
      possibleDuplicateOf: result.duplicateOf,
    };
  },
});

/**
 * Saves a rule suggestion. It has status "suggested", so matchRule skips it
 * at import until Marcus approves it on the Rules page.
 */
export const suggestRule = mutation({
  args: {
    apiKey: v.string(),
    pattern: v.string(),
    match: ruleMatch,
    categoryId: v.string(),
    sourceId: v.optional(v.string()),
    setType: v.optional(txnType),
    setExcluded: v.optional(v.boolean()),
    reason: v.string(),
    agentLabel: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { userId, keyId } = await requireApiKeyUser(ctx, args.apiKey);
    const pattern = normalisePattern(args.pattern);
    if (pattern.length < 2 || pattern.length > 80) {
      throw new ConvexError({ code: "bad_input", message: "pattern must be 2 to 80 characters, compared with merchantKey." });
    }
    const reason = args.reason.trim().slice(0, REASON_MAX);
    if (reason === "") throw new ConvexError({ code: "bad_input", message: "Give a short reason for Marcus." });
    const category = await ownedCategory(ctx, userId, args.categoryId);
    const sourceId = args.sourceId ? (await ownedSource(ctx, userId, args.sourceId))._id : undefined;

    const samePattern = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_pattern", (q) => q.eq("userId", userId).eq("pattern", pattern))
      .take(50);
    const same = samePattern.find((r) => r.match === args.match && r.sourceId === sourceId);
    if (same) {
      return {
        id: same._id,
        status: same.status,
        created: false,
        message:
          same.status === "active"
            ? "An active rule with this pattern exists. Nothing changed."
            : "This rule is already waiting for Marcus. Nothing changed.",
      };
    }
    const open = await ctx.db
      .query("merchantRules")
      .withIndex("by_userId_and_status_and_priority", (q) => q.eq("userId", userId).eq("status", "suggested"))
      .take(OPEN_SUGGESTIONS_MAX);
    if (open.length >= OPEN_SUGGESTIONS_MAX) {
      throw new ConvexError({ code: "too_many_suggestions", message: `${OPEN_SUGGESTIONS_MAX} suggestions are waiting. Ask Marcus to review them first.` });
    }
    const id = await ctx.db.insert("merchantRules", {
      userId,
      match: args.match,
      pattern,
      sourceId,
      categoryId: category._id,
      setType: args.setType,
      setExcluded: args.setExcluded,
      priority: 0,
      origin: "agent",
      status: "suggested",
      suggestedBy: args.agentLabel?.trim().slice(0, 40) || undefined,
      reason,
      apiKeyId: keyId,
      hits: 0,
      createdAt: Date.now(),
    });
    return { id, status: "suggested" as const, created: true, message: "Saved as a suggestion. It does nothing until Marcus approves it." };
  },
});

