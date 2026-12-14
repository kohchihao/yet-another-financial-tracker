import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { assertOwned, requireSessionUser } from "../lib/spending/auth";
import { clearDuplicateTwins } from "../lib/spending/review";
import { listSources } from "../lib/spending/catalog";
import { monthsBetween } from "../lib/spending/spend";
import { driveFileStatus } from "./validators";

/** Imported statements, newest statement month first. */
export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    const userId = await requireSessionUser(ctx);
    return ctx.db
      .query("statements")
      .withIndex("by_userId_and_statementMonth", (q) => q.eq("userId", userId))
      .order("desc")
      .paginate(paginationOpts);
  },
});

const coverageCell = v.object({
  month: v.string(),
  /** imported: a statement exists. missing: none yet. before_start: before the source's activeFromMonth. */
  status: v.union(v.literal("imported"), v.literal("missing"), v.literal("before_start")),
  statementId: v.optional(v.id("statements")),
  origin: v.optional(v.string()),
  rowCount: v.optional(v.number()),
});

/**
 * Source × statement month grid for the Import page. Rows are the active
 * sources in their order, plus archived sources that have a statement in
 * the range.
 */
export const coverage = query({
  args: { fromMonth: v.string(), toMonth: v.string() },
  returns: v.object({
    months: v.array(v.string()),
    sources: v.array(
      v.object({
        sourceId: v.id("fundingSources"),
        name: v.string(),
        last4: v.optional(v.string()),
        archived: v.boolean(),
        cells: v.array(coverageCell),
      }),
    ),
  }),
  handler: async (ctx, { fromMonth, toMonth }) => {
    const userId = await requireSessionUser(ctx);
    const months = monthsBetween(fromMonth, toMonth);
    const statements = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_statementMonth", (q) =>
        q.eq("userId", userId).gte("statementMonth", fromMonth).lte("statementMonth", toMonth),
      )
      .take(2000);
    const byKey = new Map(statements.map((s) => [`${s.sourceId}|${s.statementMonth}`, s]));
    const withStatements = new Set<string>(statements.map((s) => s.sourceId));

    // Cash has no statements, so it has no coverage row.
    const sources = (await listSources(ctx, userId, { includeArchived: true })).filter(
      (source) => source.kind !== "cash" && (source.archivedAt === undefined || withStatements.has(source._id)),
    );
    return {
      months,
      sources: sources.map((source) => ({
        sourceId: source._id,
        name: source.name,
        last4: source.last4,
        archived: source.archivedAt !== undefined,
        cells: months.map((month) => {
          const statement = byKey.get(`${source._id}|${month}`);
          if (statement) {
            return {
              month,
              status: "imported" as const,
              statementId: statement._id,
              origin: statement.origin,
              rowCount: statement.rowCount,
            };
          }
          const beforeStart = source.activeFromMonth !== undefined && month < source.activeFromMonth;
          return { month, status: beforeStart ? ("before_start" as const) : ("missing" as const) };
        }),
      })),
    };
  },
});

/** Drive files with one status (failed or skipped for the Files tab), newest first. */
export const filesByStatus = query({
  args: { status: driveFileStatus },
  handler: async (ctx, { status }) => {
    const userId = await requireSessionUser(ctx);
    return ctx.db
      .query("driveFiles")
      .withIndex("by_userId_and_status", (q) => q.eq("userId", userId).eq("status", status))
      .order("desc")
      .take(200);
  },
});

/** Rows one statement can hold (the import takes at most 500). */
const STATEMENT_ROW_LIMIT = 1000;

/**
 * Deletes a statement and its rows. Its Drive file becomes "failed:
 * deleted by user", so the next agent run can import it again. Rules and
 * categories stay, so a re-import uses them.
 */
export const remove = mutation({
  args: { id: v.id("statements") },
  returns: v.object({ rowsDeleted: v.number() }),
  handler: async (ctx, { id }) => {
    const userId = await requireSessionUser(ctx);
    const statement = assertOwned(await ctx.db.get(id), userId);
    const rows = await ctx.db
      .query("spendingTransactions")
      .withIndex("by_statementId", (q) => q.eq("statementId", id))
      .take(STATEMENT_ROW_LIMIT + 1);
    if (rows.length > STATEMENT_ROW_LIMIT) {
      throw new ConvexError(`This statement has more than ${STATEMENT_ROW_LIMIT} rows. Delete it in parts.`);
    }
    for (const row of rows) await ctx.db.delete(row._id);
    for (const row of rows) await clearDuplicateTwins(ctx, row);
    await ctx.db.delete(id);

    if (statement.driveFileId) {
      const driveFileId = statement.driveFileId;
      const file = await ctx.db
        .query("driveFiles")
        .withIndex("by_userId_and_driveFileId", (q) => q.eq("userId", userId).eq("driveFileId", driveFileId))
        .unique();
      if (file) {
        await ctx.db.patch(file._id, { status: "failed", reason: "deleted by user", statementId: undefined, updatedAt: Date.now() });
      }
    }
    return { rowsDeleted: rows.length };
  },
});

/** The most recently imported statement (by import time), for the Import page. */
export const latest = query({
  args: {},
  handler: async (ctx) => {
    const userId = await requireSessionUser(ctx);
    const recent = await ctx.db
      .query("statements")
      .withIndex("by_userId_and_statementMonth", (q) => q.eq("userId", userId))
      .order("desc")
      .take(100);
    const nonBackfill = recent.filter((s) => s.origin !== "backfill");
    const pool = nonBackfill.length > 0 ? nonBackfill : recent;
    return pool.reduce<(typeof pool)[number] | null>((best, s) => (best === null || s.importedAt > best.importedAt ? s : best), null);
  },
});
