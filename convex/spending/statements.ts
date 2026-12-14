import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { query } from "../_generated/server";
import { requireSessionUser } from "../lib/spending/auth";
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

    const sources = (await listSources(ctx, userId, { includeArchived: true })).filter(
      (source) => source.archivedAt === undefined || withStatements.has(source._id),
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
